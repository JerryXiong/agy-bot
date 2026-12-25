import Foundation

public enum EntityKind: String, Codable, Sendable, Equatable {
    case chief
    case bot
    case group
}

public enum EngineKind: String, Codable, Sendable, Equatable {
    case acp
    case local
}

public struct PausedRoutineNote: Codable, Sendable, Equatable, Hashable, Identifiable {
    public var id: String { "\(title)|\(schedule)|\(description)" }
    public var title: String
    public var schedule: String
    public var description: String
    public var status: String

    public init(title: String, schedule: String = "", description: String = "", status: String = "paused") {
        self.title = title
        self.schedule = schedule
        self.description = description
        self.status = status
    }

    enum CodingKeys: String, CodingKey {
        case title, schedule, description, status
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        schedule = (try? c.decode(String.self, forKey: .schedule)) ?? ""
        description = (try? c.decode(String.self, forKey: .description)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? "paused"
    }
}

public struct Entity: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var kind: EntityKind
    public var name: String
    public var short: String
    public var role: String
    public var subtitle: String
    public var color: String
    public var bg1: String
    public var bg2: String
    public var avatarUrl: String
    public var pinned: Bool
    public var unread: Int
    public var lastTime: String
    public var lastPreview: String
    public var lastMessageAt: String
    public var engine: EngineKind
    public var model: String
    public var tone: String
    public var instructions: String
    public var memory: String
    public var pausedRoutines: [PausedRoutineNote]
    public var sandbox: Bool
    public var skills: [String]
    public var keywords: String
    public var members: [String]
    public var agyConversationId: String?
    public var clearedSeq: Int
    public var custom: Bool
    public var createdAt: String
    public var contextUsage: ContextUsageInfo?

    public init(
        id: String,
        kind: EntityKind = .bot,
        name: String,
        short: String = "BT",
        role: String = "",
        subtitle: String = "",
        color: String = "#5EB5F7",
        bg1: String = "#1E3A5F",
        bg2: String = "#0F223A",
        avatarUrl: String = "",
        pinned: Bool = false,
        unread: Int = 0,
        lastTime: String = "",
        lastPreview: String = "",
        lastMessageAt: String = "",
        engine: EngineKind = .acp,
        model: String = "gemini-4-hydrogen-medium",
        tone: String = "",
        instructions: String = "",
        memory: String = "",
        pausedRoutines: [PausedRoutineNote] = [],
        sandbox: Bool = true,
        skills: [String] = [],
        keywords: String = "",
        members: [String] = [],
        agyConversationId: String? = nil,
        clearedSeq: Int = 0,
        custom: Bool = false,
        createdAt: String = "",
        contextUsage: ContextUsageInfo? = nil
    ) {
        self.id = id
        self.kind = kind
        self.name = name
        self.short = short
        self.role = role
        self.subtitle = subtitle
        self.color = color
        self.bg1 = bg1
        self.bg2 = bg2
        self.avatarUrl = avatarUrl
        self.pinned = pinned
        self.unread = unread
        self.lastTime = lastTime
        self.lastPreview = lastPreview
        self.lastMessageAt = lastMessageAt
        self.engine = engine
        self.model = model
        self.tone = tone
        self.instructions = instructions
        self.memory = memory
        self.pausedRoutines = pausedRoutines
        self.sandbox = sandbox
        self.skills = skills
        self.keywords = keywords
        self.members = members
        self.agyConversationId = agyConversationId
        self.clearedSeq = clearedSeq
        self.custom = custom
        self.createdAt = createdAt
        self.contextUsage = contextUsage
    }

    enum CodingKeys: String, CodingKey {
        case id, kind, name, short, role, subtitle, color, bg1, bg2, avatarUrl
        case pinned, unread, lastTime, lastPreview, lastMessageAt, engine, model
        case tone, instructions, memory, pausedRoutines
        case sandbox, skills, keywords, members, agyConversationId
        case clearedSeq, custom, createdAt, contextUsage
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        let kindRaw = (try? c.decode(String.self, forKey: .kind)) ?? "bot"
        kind = EntityKind(rawValue: kindRaw) ?? .bot
        name = (try? c.decode(String.self, forKey: .name)) ?? id
        short = (try? c.decode(String.self, forKey: .short)) ?? String(name.prefix(2))
        role = (try? c.decode(String.self, forKey: .role)) ?? ""
        subtitle = (try? c.decode(String.self, forKey: .subtitle)) ?? ""
        color = (try? c.decode(String.self, forKey: .color)) ?? "#5EB5F7"
        bg1 = (try? c.decode(String.self, forKey: .bg1)) ?? "#1E3A5F"
        bg2 = (try? c.decode(String.self, forKey: .bg2)) ?? "#0F223A"
        avatarUrl = (try? c.decode(String.self, forKey: .avatarUrl)) ?? ""
        pinned = Self.decodeFlexibleBool(c, forKey: .pinned, default: false)
        unread = (try? c.decode(Int.self, forKey: .unread)) ?? 0
        lastTime = (try? c.decode(String.self, forKey: .lastTime)) ?? ""
        lastPreview = (try? c.decode(String.self, forKey: .lastPreview)) ?? ""
        lastMessageAt = (try? c.decode(String.self, forKey: .lastMessageAt)) ?? ""
        let engineRaw = ((try? c.decode(String.self, forKey: .engine)) ?? "acp").lowercased()
        engine = engineRaw == "local" ? .local : .acp
        model = (try? c.decode(String.self, forKey: .model)) ?? ""
        tone = (try? c.decode(String.self, forKey: .tone)) ?? ""
        instructions = (try? c.decode(String.self, forKey: .instructions)) ?? ""
        memory = (try? c.decode(String.self, forKey: .memory)) ?? ""
        pausedRoutines = (try? c.decode([PausedRoutineNote].self, forKey: .pausedRoutines)) ?? []
        sandbox = Self.decodeFlexibleBool(c, forKey: .sandbox, default: true)
        skills = (try? c.decode([String].self, forKey: .skills)) ?? []
        keywords = (try? c.decode(String.self, forKey: .keywords)) ?? ""
        members = (try? c.decode([String].self, forKey: .members)) ?? []
        agyConversationId = try? c.decodeIfPresent(String.self, forKey: .agyConversationId)
        clearedSeq = (try? c.decode(Int.self, forKey: .clearedSeq)) ?? 0
        custom = Self.decodeFlexibleBool(c, forKey: .custom, default: false)
        createdAt = (try? c.decode(String.self, forKey: .createdAt)) ?? ""
        contextUsage = try? c.decodeIfPresent(ContextUsageInfo.self, forKey: .contextUsage)
    }

    private static func decodeFlexibleBool(
        _ c: KeyedDecodingContainer<CodingKeys>,
        forKey key: CodingKeys,
        default fallback: Bool
    ) -> Bool {
        if let b = try? c.decode(Bool.self, forKey: key) { return b }
        if let i = try? c.decode(Int.self, forKey: key) { return i != 0 }
        return fallback
    }

    public var sortRank: Int {
        switch kind {
        case .chief: return 0
        case .bot: return 1
        case .group: return 2
        }
    }

    public var effectiveTimestamp: String {
        lastMessageAt.isEmpty ? createdAt : lastMessageAt
    }

    public static func sortRoster(_ list: [Entity]) -> [Entity] {
        list.sorted { a, b in
            if a.pinned != b.pinned { return a.pinned && !b.pinned }
            if a.sortRank != b.sortRank { return a.sortRank < b.sortRank }
            if a.effectiveTimestamp != b.effectiveTimestamp {
                return a.effectiveTimestamp > b.effectiveTimestamp
            }
            return a.createdAt < b.createdAt
        }
    }
}
