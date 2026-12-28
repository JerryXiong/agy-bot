import Foundation

public struct SSEReadyPayload: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var serverInstanceId: String?
    public var latestEventId: Int?
    public var replayed: Int?
    public var syncRequired: Bool?
}

public struct SSEPermissionResolvedPayload: Codable, Sendable, Equatable {
    public var id: String
    public var runId: String?
    public var threadId: String?
    public var optionId: String?
    public var cancelled: Bool?
}

public struct SSEThreadClearedPayload: Codable, Sendable, Equatable {
    public var threadId: String
    public var entity: Entity?
}

public struct SSEMessageEnvelope: Codable, Sendable, Equatable {
    public var threadId: String?
    public var message: ChatMessage?
}

public struct SSEEntityEnvelope: Codable, Sendable, Equatable {
    public var entity: Entity?
    public var bot: Entity?
}

public struct SSEBotDeletedPayload: Codable, Sendable, Equatable {
    public var id: String?
    public var botId: String?

    public var resolvedId: String? { id ?? botId }
}

public struct SSESupersededPayload: Codable, Sendable, Equatable {
    public var reason: String?
}

public struct SSEJobsUpdatedPayload: Codable, Sendable, Equatable {
    public var jobs: [ScheduledJob]?
}

public struct SSEJobRunUpdatedPayload: Codable, Sendable, Equatable {
    public var run: ScheduledJobRun?
}

public struct SSEJobApprovalUpdatedPayload: Codable, Sendable, Equatable {
    public var approval: ScheduledJobApproval?
    public var pendingApprovals: [ScheduledJobApproval]?
}

public enum SSEEvent: Sendable, Equatable {
    case ready(SSEReadyPayload)
    case ping
    case messageAdded(threadId: String, message: ChatMessage)
    case messageUpdated(threadId: String, message: ChatMessage)
    case threadCleared(threadId: String, entity: Entity?)
    case entityUpdated(Entity)
    case botCreated(Entity)
    case botDeleted(id: String)
    case runStatus(ActiveRun)
    case permissionRequest(PendingPermission)
    case permissionResolved(SSEPermissionResolvedPayload)
    case permissionGrantsChanged([PermissionGrant])
    case permissionAutoGranted(SSEPermissionAutoGrantedPayload)
    case jobsUpdated([ScheduledJob])
    case jobRunUpdated(ScheduledJobRun)
    case jobApprovalUpdated([ScheduledJobApproval])
    case superseded(reason: String)
    case authRevoked
    case authTokensUpdated
    case localSettingsUpdated(LocalLlmSettingsPayload)
    case modelProvidersUpdated(ModelProvidersResponse)
    case acpProxyUpdated(AcpProxyState)
    case disconnected(errorDescription: String?)
    case unknown(name: String, eventId: Int?)
}

public struct RawSSEFrame: Sendable, Equatable {
    public var id: Int?
    public var event: String
    public var data: String
}

/// Pure stateful SSE line/frame parser for deterministic unit testing and URLSession.bytes streaming.
public struct SSEFrameParser: Sendable {
    private var currentId: String?
    private var currentEvent: String?
    private var dataLines: [String] = []

    public init() {}

    public mutating func feedLine(_ rawLine: String) -> RawSSEFrame? {
        let line = rawLine.hasSuffix("\r") ? String(rawLine.dropLast()) : rawLine
        if line.isEmpty {
            return flush()
        }
        if line.hasPrefix(":") {
            return nil
        }
        if let colon = line.firstIndex(of: ":") {
            let field = String(line[..<colon])
            var value = String(line[line.index(after: colon)...])
            if value.hasPrefix(" ") {
                value.removeFirst()
            }
            switch field {
            case "id": currentId = value
            case "event": currentEvent = value
            case "data": dataLines.append(value)
            default: break
            }
        }
        return nil
    }

    public mutating func flush() -> RawSSEFrame? {
        defer {
            currentId = nil
            currentEvent = nil
            dataLines.removeAll(keepingCapacity: true)
        }
        guard !dataLines.isEmpty || currentEvent != nil else { return nil }
        let frame = RawSSEFrame(
            id: currentId.flatMap { Int($0.trimmingCharacters(in: .whitespaces)) },
            event: currentEvent ?? "message",
            data: dataLines.joined(separator: "\n")
        )
        return frame
    }

    public static func decodeEvent(from frame: RawSSEFrame, decoder: JSONDecoder = JSONDecoder()) -> SSEEvent {
        let data = Data(frame.data.utf8)
        switch frame.event {
        case "ready":
            let payload = (try? decoder.decode(SSEReadyPayload.self, from: data)) ?? SSEReadyPayload()
            return .ready(payload)
        case "ping":
            return .ping
        case "auth_revoked":
            return .authRevoked
        case "auth_tokens_updated":
            return .authTokensUpdated
        case "local_settings_updated":
            if let payload = try? decoder.decode(LocalLlmSettingsPayload.self, from: data) {
                return .localSettingsUpdated(payload)
            }
        case "model_providers_updated":
            if let payload = try? decoder.decode(ModelProvidersResponse.self, from: data) {
                return .modelProvidersUpdated(payload)
            }
        case "acp_proxy_updated":
            if let payload = try? decoder.decode(AcpProxyState.self, from: data) {
                return .acpProxyUpdated(payload)
            }
        case "jobs_updated":
            if let payload = try? decoder.decode(SSEJobsUpdatedPayload.self, from: data), let jobs = payload.jobs {
                return .jobsUpdated(jobs)
            }
        case "job_run_updated":
            if let payload = try? decoder.decode(SSEJobRunUpdatedPayload.self, from: data), let run = payload.run {
                return .jobRunUpdated(run)
            }
        case "job_approval_updated":
            if let payload = try? decoder.decode(SSEJobApprovalUpdatedPayload.self, from: data),
               let approvals = payload.pendingApprovals {
                return .jobApprovalUpdated(approvals)
            }
        case "superseded":
            let payload = try? decoder.decode(SSESupersededPayload.self, from: data)
            return .superseded(reason: payload?.reason ?? "max_clients")
        case "message_added":
            if let env = try? decoder.decode(SSEMessageEnvelope.self, from: data), var msg = env.message {
                let tid = env.threadId ?? msg.threadId
                if msg.threadId.isEmpty { msg.threadId = tid }
                return .messageAdded(threadId: tid, message: msg)
            }
        case "message_updated":
            if let env = try? decoder.decode(SSEMessageEnvelope.self, from: data), var msg = env.message {
                let tid = env.threadId ?? msg.threadId
                if msg.threadId.isEmpty { msg.threadId = tid }
                return .messageUpdated(threadId: tid, message: msg)
            }
        case "thread_cleared":
            if let payload = try? decoder.decode(SSEThreadClearedPayload.self, from: data) {
                return .threadCleared(threadId: payload.threadId, entity: payload.entity)
            }
        case "entity_updated":
            if let env = try? decoder.decode(SSEEntityEnvelope.self, from: data), let entity = env.entity ?? env.bot {
                return .entityUpdated(entity)
            }
        case "bot_created":
            if let env = try? decoder.decode(SSEEntityEnvelope.self, from: data), let entity = env.entity ?? env.bot {
                return .botCreated(entity)
            }
        case "bot_deleted":
            if let payload = try? decoder.decode(SSEBotDeletedPayload.self, from: data), let id = payload.resolvedId {
                return .botDeleted(id: id)
            }
        case "run_status":
            if let run = try? decoder.decode(ActiveRun.self, from: data) {
                return .runStatus(run)
            }
        case "permission_request":
            if let perm = try? decoder.decode(PendingPermission.self, from: data) {
                return .permissionRequest(perm)
            }
        case "permission_resolved":
            if let payload = try? decoder.decode(SSEPermissionResolvedPayload.self, from: data) {
                return .permissionResolved(payload)
            }
        case "permission_grants_changed":
            if let payload = try? decoder.decode(PermissionGrantsResponse.self, from: data) {
                return .permissionGrantsChanged(payload.grants)
            }
        case "permission_auto_granted":
            if let payload = try? decoder.decode(SSEPermissionAutoGrantedPayload.self, from: data) {
                return .permissionAutoGranted(payload)
            }
        default:
            break
        }
        return .unknown(name: frame.event, eventId: frame.id)
    }
}

public struct SSEStreamPacket: Sendable, Equatable {
    public let eventId: Int?
    public let event: SSEEvent
}

/// Native URLSession.bytes SSE client with Last-Event-ID replay and exponential backoff reconnect.
public final class SSEClient: Sendable {
    private let session: URLSession

    public init() {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 35
        config.timeoutIntervalForResource = 60 * 60 * 24
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.urlCache = nil
        self.session = URLSession(configuration: config)
    }

    public func stream(
        baseURL: URL,
        token: String?,
        clientId: String,
        initialLastEventId: Int? = nil
    ) -> AsyncStream<SSEStreamPacket> {
        let session = self.session
        return AsyncStream { continuation in
            let task = Task {
                var lastEventId = initialLastEventId
                var backoffSeconds: Double = 1.0
                let decoder = JSONDecoder()

                while !Task.isCancelled {
                    do {
                        let eventsBase = baseURL.appendingPathComponent("api/events")
                        guard var components = URLComponents(url: eventsBase, resolvingAgainstBaseURL: false) else {
                            continuation.finish()
                            return
                        }
                        var items = [URLQueryItem(name: "clientId", value: clientId)]
                        if let lid = lastEventId, lid > 0 {
                            items.append(URLQueryItem(name: "lastEventId", value: String(lid)))
                        }
                        components.queryItems = items
                        guard let url = components.url else {
                            continuation.finish()
                            return
                        }

                        var req = URLRequest(url: url)
                        req.httpMethod = "GET"
                        req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                        req.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
                        if let lid = lastEventId, lid > 0 {
                            req.setValue(String(lid), forHTTPHeaderField: "Last-Event-ID")
                        }
                        if let token, !token.isEmpty {
                            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
                        }

                        let (bytes, response) = try await session.bytes(for: req)
                        guard let http = response as? HTTPURLResponse else {
                            throw APIError.networkError("Invalid SSE HTTP response")
                        }
                        if http.statusCode == 401 {
                            continuation.yield(SSEStreamPacket(eventId: nil, event: .authRevoked))
                            continuation.finish()
                            return
                        }
                        guard http.statusCode == 200 else {
                            throw APIError.httpError(status: http.statusCode, code: "", message: "SSE HTTP \(http.statusCode)")
                        }

                        backoffSeconds = 1.0
                        var parser = SSEFrameParser()
                        var lineBuffer = Data()

                        for try await byte in bytes {
                            if Task.isCancelled { break }
                            if byte == 0x0A { // '\n'
                                let line = String(data: lineBuffer, encoding: .utf8) ?? ""
                                lineBuffer.removeAll(keepingCapacity: true)
                                if let frame = parser.feedLine(line) {
                                    if let fid = frame.id {
                                        lastEventId = fid
                                    }
                                    let ev = SSEFrameParser.decodeEvent(from: frame, decoder: decoder)
                                    if case .ready(let ready) = ev, let latest = ready.latestEventId, latest > (lastEventId ?? 0) {
                                        lastEventId = latest
                                    }
                                    continuation.yield(SSEStreamPacket(eventId: frame.id, event: ev))
                                    if case .authRevoked = ev {
                                        continuation.finish()
                                        return
                                    }
                                    if case .superseded(let reason) = ev, reason != "replaced" {
                                        continuation.finish()
                                        return
                                    }
                                }
                            } else {
                                lineBuffer.append(byte)
                            }
                        }

                        if !Task.isCancelled {
                            continuation.yield(SSEStreamPacket(eventId: nil, event: .disconnected(errorDescription: nil)))
                        }
                    } catch {
                        if Task.isCancelled { break }
                        continuation.yield(
                            SSEStreamPacket(eventId: nil, event: .disconnected(errorDescription: error.localizedDescription))
                        )
                    }

                    if Task.isCancelled { break }
                    let sleepNs = UInt64(backoffSeconds * 1_000_000_000)
                    try? await Task.sleep(nanoseconds: sleepNs)
                    backoffSeconds = min(15.0, backoffSeconds * 2.0)
                }
                continuation.finish()
            }

            continuation.onTermination = { _ in
                task.cancel()
            }
        }
    }
}
