import Foundation
import GRDB

public struct CachedWorkspaceSnapshot: Sendable, Equatable {
    public var serverInstanceId: String?
    public var syncCursor: Int
    public var lastEventId: Int
    public var entities: [Entity]
    public var messagesByThread: [String: [ChatMessage]]
    public var threadMeta: [String: ThreadMeta]

    public init(
        serverInstanceId: String? = nil,
        syncCursor: Int = 0,
        lastEventId: Int = 0,
        entities: [Entity] = [],
        messagesByThread: [String: [ChatMessage]] = [:],
        threadMeta: [String: ThreadMeta] = [:]
    ) {
        self.serverInstanceId = serverInstanceId
        self.syncCursor = syncCursor
        self.lastEventId = lastEventId
        self.entities = entities
        self.messagesByThread = messagesByThread
        self.threadMeta = threadMeta
    }
}

/// GRDB-backed WAL SQLite cache enabling 0ms cold launch and incremental /api/sync catch-up.
public actor LocalCacheStore {
    private let dbWriter: any DatabaseWriter
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder

    public init(path: String) throws {
        let url = URL(fileURLWithPath: path)
        try FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        var config = Configuration()
        config.busyMode = .timeout(5.0)
        let pool = try DatabasePool(path: path, configuration: config)
        self.dbWriter = pool
        self.encoder = JSONEncoder()
        self.decoder = JSONDecoder()
        try Self.migrate(pool)
    }

    /// In-memory database initializer for fast unit tests.
    public init(inMemory: Bool = true) throws {
        let queue = try DatabaseQueue()
        self.dbWriter = queue
        self.encoder = JSONEncoder()
        self.decoder = JSONDecoder()
        try Self.migrate(queue)
    }

    public static func defaultCachePath(for profileId: String) -> String {
        let fm = FileManager.default
        let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? fm.temporaryDirectory
        let safeId = profileId.replacingOccurrences(of: "[^a-zA-Z0-9._-]", with: "_", options: .regularExpression)
        return appSupport
            .appendingPathComponent("AgyBot", isDirectory: true)
            .appendingPathComponent("cache", isDirectory: true)
            .appendingPathComponent("\(safeId).sqlite")
            .path
    }

    private static func migrate(_ writer: any DatabaseWriter) throws {
        var migrator = DatabaseMigrator()
        migrator.registerMigration("v1_initial_cache") { db in
            try db.create(table: "cached_entities", ifNotExists: true) { t in
                t.column("id", .text).primaryKey()
                t.column("payload_json", .text).notNull()
                t.column("updated_at", .double).notNull()
            }
            try db.create(table: "cached_messages", ifNotExists: true) { t in
                t.column("id", .text).primaryKey()
                t.column("thread_id", .text).notNull()
                t.column("seq", .integer).notNull()
                t.column("updated_seq", .integer).notNull()
                t.column("payload_json", .text).notNull()
            }
            try db.create(
                index: "idx_cached_messages_thread_seq",
                on: "cached_messages",
                columns: ["thread_id", "seq"],
                ifNotExists: true
            )
            try db.create(table: "cached_thread_meta", ifNotExists: true) { t in
                t.column("thread_id", .text).primaryKey()
                t.column("total_count", .integer).notNull().defaults(to: 0)
                t.column("has_more_before", .boolean).notNull().defaults(to: false)
                t.column("oldest_cursor", .text)
                t.column("newest_cursor", .text)
                t.column("latest_seq", .integer).notNull().defaults(to: 0)
            }
            try db.create(table: "sync_state", ifNotExists: true) { t in
                t.column("key", .text).primaryKey()
                t.column("value", .text).notNull()
            }
        }
        try migrator.migrate(writer)
    }

    public func loadSnapshot(messagesPerThreadLimit: Int = 80) throws -> CachedWorkspaceSnapshot {
        let dec = decoder
        return try dbWriter.read { db in
            let entityRows = try Row.fetchAll(db, sql: "SELECT payload_json FROM cached_entities")
            var entities: [Entity] = []
            for row in entityRows {
                let raw: String = row["payload_json"]
                if let data = raw.data(using: .utf8), let e = try? dec.decode(Entity.self, from: data) {
                    entities.append(e)
                }
            }
            entities = Entity.sortRoster(entities)

            var messagesByThread: [String: [ChatMessage]] = [:]
            for entity in entities {
                let msgRows = try Row.fetchAll(
                    db,
                    sql: """
                    SELECT payload_json FROM (
                        SELECT rowid AS _rid, seq, payload_json FROM cached_messages
                        WHERE thread_id = ?
                        ORDER BY seq DESC, _rid DESC
                        LIMIT ?
                    ) ORDER BY seq ASC, _rid ASC
                    """,
                    arguments: [entity.id, messagesPerThreadLimit]
                )
                var list: [ChatMessage] = []
                for row in msgRows {
                    let raw: String = row["payload_json"]
                    if let data = raw.data(using: .utf8), let m = try? dec.decode(ChatMessage.self, from: data) {
                        list.append(m)
                    }
                }
                messagesByThread[entity.id] = list
            }

            var threadMeta: [String: ThreadMeta] = [:]
            let metaRows = try Row.fetchAll(db, sql: "SELECT * FROM cached_thread_meta")
            for row in metaRows {
                let tid: String = row["thread_id"]
                threadMeta[tid] = ThreadMeta(
                    totalCount: row["total_count"],
                    hasMoreBefore: row["has_more_before"],
                    oldestCursor: row["oldest_cursor"],
                    newestCursor: row["newest_cursor"],
                    latestSeq: row["latest_seq"]
                )
            }

            let stateRows = try Row.fetchAll(db, sql: "SELECT key, value FROM sync_state")
            var stateMap: [String: String] = [:]
            for row in stateRows {
                stateMap[row["key"]] = row["value"]
            }

            return CachedWorkspaceSnapshot(
                serverInstanceId: stateMap["server_instance_id"],
                syncCursor: Int(stateMap["sync_cursor"] ?? "0") ?? 0,
                lastEventId: Int(stateMap["last_event_id"] ?? "0") ?? 0,
                entities: entities,
                messagesByThread: messagesByThread,
                threadMeta: threadMeta
            )
        }
    }

    public func saveBootstrap(_ bootstrap: BootstrapResponse) throws {
        let enc = encoder
        let now = Date().timeIntervalSince1970
        try dbWriter.write { db in
            try db.execute(sql: "DELETE FROM cached_entities")
            for entity in bootstrap.entities {
                let json = String(data: try enc.encode(entity), encoding: .utf8) ?? "{}"
                try db.execute(
                    sql: "INSERT OR REPLACE INTO cached_entities (id, payload_json, updated_at) VALUES (?, ?, ?)",
                    arguments: [entity.id, json, now]
                )
            }

            // Keep previously cached older pages; upsert freshly fetched messages cleanly.
            for (threadId, messages) in bootstrap.messagesByThread {
                for msg in messages {
                    var normalized = msg
                    if normalized.threadId.isEmpty { normalized.threadId = threadId }
                    let json = String(data: try enc.encode(normalized), encoding: .utf8) ?? "{}"
                    try db.execute(
                        sql: """
                        INSERT OR REPLACE INTO cached_messages (id, thread_id, seq, updated_seq, payload_json)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        arguments: [normalized.id, normalized.threadId, normalized.seq, normalized.updatedSeq, json]
                    )
                }
            }

            if let metaMap = bootstrap.threadMeta {
                for (tid, meta) in metaMap {
                    try db.execute(
                        sql: """
                        INSERT OR REPLACE INTO cached_thread_meta
                        (thread_id, total_count, has_more_before, oldest_cursor, newest_cursor, latest_seq)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        arguments: [tid, meta.totalCount, meta.hasMoreBefore, meta.oldestCursor, meta.newestCursor, meta.latestSeq]
                    )
                }
            }

            if let instanceId = bootstrap.serverInstanceId {
                try db.execute(
                    sql: "INSERT OR REPLACE INTO sync_state (key, value) VALUES ('server_instance_id', ?)",
                    arguments: [instanceId]
                )
            }
            if let cursor = bootstrap.syncCursor {
                try db.execute(
                    sql: "INSERT OR REPLACE INTO sync_state (key, value) VALUES ('sync_cursor', ?)",
                    arguments: [String(cursor)]
                )
            }
        }
    }

    public func applySyncDelta(_ delta: SyncResponse) throws {
        let enc = encoder
        let now = Date().timeIntervalSince1970
        try dbWriter.write { db in
            for cleared in delta.clearedThreads {
                try db.execute(
                    sql: "DELETE FROM cached_messages WHERE thread_id = ? AND seq <= ?",
                    arguments: [cleared.threadId, cleared.clearedSeq]
                )
                try db.execute(
                    sql: "UPDATE cached_thread_meta SET has_more_before = 0, oldest_cursor = NULL WHERE thread_id = ?",
                    arguments: [cleared.threadId]
                )
            }

            try db.execute(sql: "DELETE FROM cached_entities")
            for entity in delta.entities {
                let json = String(data: try enc.encode(entity), encoding: .utf8) ?? "{}"
                try db.execute(
                    sql: "INSERT OR REPLACE INTO cached_entities (id, payload_json, updated_at) VALUES (?, ?, ?)",
                    arguments: [entity.id, json, now]
                )
            }

            for msg in delta.messages {
                let json = String(data: try enc.encode(msg), encoding: .utf8) ?? "{}"
                try db.execute(
                    sql: """
                    INSERT OR REPLACE INTO cached_messages (id, thread_id, seq, updated_seq, payload_json)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    arguments: [msg.id, msg.threadId, msg.seq, msg.updatedSeq, json]
                )
            }

            try db.execute(
                sql: "INSERT OR REPLACE INTO sync_state (key, value) VALUES ('server_instance_id', ?)",
                arguments: [delta.serverInstanceId]
            )
            let nextCursor = delta.hasMore ? delta.nextCursor : delta.syncCursor
            try db.execute(
                sql: "INSERT OR REPLACE INTO sync_state (key, value) VALUES ('sync_cursor', ?)",
                arguments: [String(nextCursor)]
            )
            try db.execute(
                sql: "INSERT OR REPLACE INTO sync_state (key, value) VALUES ('last_event_id', ?)",
                arguments: [String(delta.latestEventId)]
            )
        }
    }

    public func saveOlderPage(_ page: MessagesPageResponse) throws {
        let enc = encoder
        try dbWriter.write { db in
            for msg in page.messages {
                var normalized = msg
                if normalized.threadId.isEmpty { normalized.threadId = page.threadId }
                let json = String(data: try enc.encode(normalized), encoding: .utf8) ?? "{}"
                try db.execute(
                    sql: """
                    INSERT OR REPLACE INTO cached_messages (id, thread_id, seq, updated_seq, payload_json)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    arguments: [normalized.id, normalized.threadId, normalized.seq, normalized.updatedSeq, json]
                )
            }
            try db.execute(
                sql: """
                INSERT OR REPLACE INTO cached_thread_meta
                (thread_id, total_count, has_more_before, oldest_cursor, newest_cursor, latest_seq)
                VALUES (
                    ?,
                    COALESCE((SELECT total_count FROM cached_thread_meta WHERE thread_id = ?), 0),
                    ?,
                    ?,
                    COALESCE(?, (SELECT newest_cursor FROM cached_thread_meta WHERE thread_id = ?)),
                    ?
                )
                """,
                arguments: [
                    page.threadId,
                    page.threadId,
                    page.hasMoreBefore,
                    page.oldestCursor,
                    page.newestCursor,
                    page.threadId,
                    page.latestSeq,
                ]
            )
        }
    }

    public func upsertMessage(_ msg: ChatMessage) throws {
        let json = String(data: try encoder.encode(msg), encoding: .utf8) ?? "{}"
        try dbWriter.write { db in
            try db.execute(
                sql: """
                INSERT OR REPLACE INTO cached_messages (id, thread_id, seq, updated_seq, payload_json)
                VALUES (?, ?, ?, ?, ?)
                """,
                arguments: [msg.id, msg.threadId, msg.seq, msg.updatedSeq, json]
            )
            if msg.updatedSeq > 0 {
                let currentRaw = try String.fetchOne(db, sql: "SELECT value FROM sync_state WHERE key = 'sync_cursor'")
                let current = Int(currentRaw ?? "0") ?? 0
                if msg.updatedSeq > current {
                    try db.execute(
                        sql: "INSERT OR REPLACE INTO sync_state (key, value) VALUES ('sync_cursor', ?)",
                        arguments: [String(msg.updatedSeq)]
                    )
                }
            }
        }
    }

    public func upsertEntity(_ entity: Entity) throws {
        let json = String(data: try encoder.encode(entity), encoding: .utf8) ?? "{}"
        let now = Date().timeIntervalSince1970
        try dbWriter.write { db in
            try db.execute(
                sql: "INSERT OR REPLACE INTO cached_entities (id, payload_json, updated_at) VALUES (?, ?, ?)",
                arguments: [entity.id, json, now]
            )
        }
    }

    public func deleteEntity(id: String) throws {
        try dbWriter.write { db in
            try db.execute(sql: "DELETE FROM cached_entities WHERE id = ?", arguments: [id])
            try db.execute(sql: "DELETE FROM cached_messages WHERE thread_id = ?", arguments: [id])
            try db.execute(sql: "DELETE FROM cached_thread_meta WHERE thread_id = ?", arguments: [id])
        }
    }

    public func clearThread(id: String) throws {
        try dbWriter.write { db in
            try db.execute(sql: "DELETE FROM cached_messages WHERE thread_id = ?", arguments: [id])
            try db.execute(
                sql: "UPDATE cached_thread_meta SET has_more_before = 0, oldest_cursor = NULL, total_count = 0 WHERE thread_id = ?",
                arguments: [id]
            )
        }
    }

    public func saveLastEventId(_ eventId: Int) throws {
        try dbWriter.write { db in
            try db.execute(
                sql: "INSERT OR REPLACE INTO sync_state (key, value) VALUES ('last_event_id', ?)",
                arguments: [String(eventId)]
            )
        }
    }

    public func clearAll() throws {
        try dbWriter.write { db in
            try db.execute(sql: "DELETE FROM cached_messages")
            try db.execute(sql: "DELETE FROM cached_entities")
            try db.execute(sql: "DELETE FROM cached_thread_meta")
            try db.execute(sql: "DELETE FROM sync_state")
        }
    }
}
