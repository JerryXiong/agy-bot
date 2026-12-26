import Foundation

public enum APIError: Error, LocalizedError, Sendable, Equatable {
    case invalidURL(String)
    case authRequired
    case invalidToken
    case codeExpired
    case codeConsumed
    case invalidCode
    case rateLimited(retryAfterSeconds: Int)
    case httpError(status: Int, code: String, message: String)
    case decodingFailed(String)
    case networkError(String)

    public var errorDescription: String? {
        switch self {
        case .invalidURL(let raw): return "Invalid server URL: \(raw)"
        case .authRequired: return "Authentication required by remote host"
        case .invalidToken: return "Device token is invalid or revoked"
        case .codeExpired: return "Pairing code expired — generate a new one on the host Mac"
        case .codeConsumed: return "Pairing code has already been used"
        case .invalidCode: return "Invalid pairing code"
        case .rateLimited(let sec): return "Too many attempts. Retry in \(sec)s."
        case .httpError(let status, _, let msg): return msg.isEmpty ? "HTTP \(status)" : msg
        case .decodingFailed(let detail): return "Response decode failed: \(detail)"
        case .networkError(let detail): return detail
        }
    }
}

public struct BotCreateRequest: Encodable, Sendable {
    public var name: String
    public var role: String
    public var tone: String
    public var engine: String
    public var model: String
    public var keywords: String
    public var sandbox: Bool

    public init(
        name: String,
        role: String,
        tone: String = "",
        engine: EngineKind = .acp,
        model: String = "gemini-4-hydrogen-medium",
        keywords: String = "",
        sandbox: Bool = true
    ) {
        self.name = name
        self.role = role
        self.tone = tone
        self.engine = engine.rawValue
        self.model = model
        self.keywords = keywords
        self.sandbox = sandbox
    }
}

public struct GroupCreateRequest: Encodable, Sendable {
    public var name: String
    public var subtitle: String?
    public var members: [String]

    public init(name: String, subtitle: String? = nil, members: [String]) {
        self.name = name
        self.subtitle = subtitle
        self.members = members
    }
}

public struct BotUpdatePatch: Encodable, Sendable {
    public var name: String?
    public var role: String?
    public var tone: String?
    public var instructions: String?
    public var memory: String?
    public var pausedRoutines: [PausedRoutineNote]?
    public var engine: String?
    public var model: String?
    public var keywords: String?
    public var sandbox: Bool?
    public var subtitle: String?
    public var pinned: Bool?
    public var members: [String]?
    public var color: String?
    public var bg1: String?
    public var bg2: String?

    public init(
        name: String? = nil,
        role: String? = nil,
        tone: String? = nil,
        instructions: String? = nil,
        memory: String? = nil,
        pausedRoutines: [PausedRoutineNote]? = nil,
        engine: EngineKind? = nil,
        model: String? = nil,
        keywords: String? = nil,
        sandbox: Bool? = nil,
        subtitle: String? = nil,
        pinned: Bool? = nil,
        members: [String]? = nil,
        color: String? = nil,
        bg1: String? = nil,
        bg2: String? = nil
    ) {
        self.name = name
        self.role = role
        self.tone = tone
        self.instructions = instructions
        self.memory = memory
        self.pausedRoutines = pausedRoutines
        self.engine = engine?.rawValue
        self.model = model
        self.keywords = keywords
        self.sandbox = sandbox
        self.subtitle = subtitle
        self.pinned = pinned
        self.members = members
        self.color = color
        self.bg1 = bg1
        self.bg2 = bg2
    }
}

private struct ErrorEnvelope: Decodable {
    var error: String?
    var message: String?
    var code: String?
}

public actor AgyBotAPIClient {
    private var baseURL: URL
    private var token: String?
    private let session: URLSession
    private let decoder: JSONDecoder
    private let encoder: JSONEncoder

    public init(baseURL: URL, token: String? = nil, session: URLSession? = nil) {
        self.baseURL = baseURL
        self.token = token?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false ? token : nil
        if let session {
            self.session = session
        } else {
            let config = URLSessionConfiguration.default
            config.timeoutIntervalForRequest = 30
            config.timeoutIntervalForResource = 120
            config.requestCachePolicy = .reloadIgnoringLocalCacheData
            config.urlCache = nil
            self.session = URLSession(configuration: config)
        }
        self.decoder = JSONDecoder()
        self.encoder = JSONEncoder()
    }

    public func updateConfig(baseURL: URL, token: String?) {
        self.baseURL = baseURL
        let clean = token?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        self.token = clean.isEmpty ? nil : clean
    }

    public func currentBaseURL() -> URL { baseURL }
    public func currentToken() -> String? { token }

    private func buildURL(path: String, queryItems: [URLQueryItem] = []) throws -> URL {
        let trimmed = path.hasPrefix("/") ? String(path.dropFirst()) : path
        let combined = baseURL.appendingPathComponent(trimmed)
        guard var components = URLComponents(url: combined, resolvingAgainstBaseURL: false) else {
            throw APIError.invalidURL(combined.absoluteString)
        }
        if !queryItems.isEmpty {
            components.queryItems = queryItems
        }
        guard let url = components.url else {
            throw APIError.invalidURL(combined.absoluteString)
        }
        return url
    }

    private func makeRequest(
        method: String,
        path: String,
        queryItems: [URLQueryItem] = [],
        body: Data? = nil,
        contentType: String? = nil,
        extraHeaders: [String: String] = [:],
        timeout: TimeInterval? = nil
    ) throws -> URLRequest {
        let url = try buildURL(path: path, queryItems: queryItems)
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.cachePolicy = .reloadIgnoringLocalCacheData
        if let timeout { req.timeoutInterval = timeout }
        if let contentType {
            req.setValue(contentType, forHTTPHeaderField: "Content-Type")
        }
        if let token, !token.isEmpty {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        for (k, v) in extraHeaders {
            req.setValue(v, forHTTPHeaderField: k)
        }
        req.httpBody = body
        return req
    }

    private func performRaw(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw APIError.networkError(error.localizedDescription)
        }
        guard let http = response as? HTTPURLResponse else {
            throw APIError.networkError("Invalid HTTP response")
        }
        guard (200...299).contains(http.statusCode) else {
            let envelope = try? decoder.decode(ErrorEnvelope.self, from: data)
            let code = envelope?.code ?? ""
            let msg = envelope?.error ?? envelope?.message ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            switch (http.statusCode, code) {
            case (401, "AUTH_REQUIRED"): throw APIError.authRequired
            case (401, "INVALID_TOKEN"): throw APIError.invalidToken
            case (401, "INVALID_CODE"), (400, "INVALID_CODE"): throw APIError.invalidCode
            case (409, "CODE_CONSUMED"): throw APIError.codeConsumed
            case (410, "CODE_EXPIRED"): throw APIError.codeExpired
            case (429, _):
                let retry = Int(http.value(forHTTPHeaderField: "Retry-After") ?? "60") ?? 60
                throw APIError.rateLimited(retryAfterSeconds: retry)
            default:
                throw APIError.httpError(status: http.statusCode, code: code, message: msg)
            }
        }
        return (data, http)
    }

    private func performJSON<T: Decodable>(_ request: URLRequest, as type: T.Type) async throws -> T {
        let (data, _) = try await performRaw(request)
        do {
            return try decoder.decode(T.self, from: data)
        } catch let decodingErr as DecodingError {
            throw APIError.decodingFailed("\(T.self): \(Self.describeDecodingError(decodingErr))")
        } catch {
            throw APIError.decodingFailed("\(T.self): \(error.localizedDescription)")
        }
    }

    private static func describeDecodingError(_ error: DecodingError) -> String {
        switch error {
        case .typeMismatch(let type, let ctx):
            let path = ctx.codingPath.map(\.stringValue).joined(separator: ".")
            return "typeMismatch(\(type)) at '\(path)': \(ctx.debugDescription)"
        case .valueNotFound(let type, let ctx):
            let path = ctx.codingPath.map(\.stringValue).joined(separator: ".")
            return "valueNotFound(\(type)) at '\(path)': \(ctx.debugDescription)"
        case .keyNotFound(let key, let ctx):
            let path = (ctx.codingPath + [key]).map(\.stringValue).joined(separator: ".")
            return "keyNotFound('\(path)')"
        case .dataCorrupted(let ctx):
            let path = ctx.codingPath.map(\.stringValue).joined(separator: ".")
            return "dataCorrupted at '\(path)': \(ctx.debugDescription)"
        @unknown default:
            return error.localizedDescription
        }
    }

    // MARK: - Discovery & Auth

    public func health(timeout: TimeInterval = 5) async throws -> HealthResponse {
        let req = try makeRequest(method: "GET", path: "/api/health", timeout: timeout)
        return try await performJSON(req, as: HealthResponse.self)
    }

    public func exchangePairingCode(
        code: String,
        deviceName: String,
        platform: String = "macos"
    ) async throws -> PairingExchangeResponse {
        struct Payload: Encodable {
            let code: String
            let deviceName: String
            let platform: String
        }
        let body = try encoder.encode(Payload(code: code, deviceName: deviceName, platform: platform))
        let req = try makeRequest(
            method: "POST",
            path: "/api/pairing/exchange",
            body: body,
            contentType: "application/json"
        )
        return try await performJSON(req, as: PairingExchangeResponse.self)
    }

    public func fetchPairingInfo() async throws -> PairingInfoResponse {
        let req = try makeRequest(method: "GET", path: "/api/pairing/info", timeout: 10)
        return try await performJSON(req, as: PairingInfoResponse.self)
    }

    public func createPairingCode(
        url: String? = nil,
        hostName: String? = nil,
        label: String? = nil,
        ttlSeconds: Int? = nil
    ) async throws -> PairingCodeResponse {
        struct Payload: Encodable {
            let url: String?
            let hostName: String?
            let label: String?
            let ttlSeconds: Int?
        }
        let cleanUrl = url?.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanHost = hostName?.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanLabel = label?.trimmingCharacters(in: .whitespacesAndNewlines)
        let body = try encoder.encode(
            Payload(
                url: (cleanUrl?.isEmpty == false) ? cleanUrl : nil,
                hostName: (cleanHost?.isEmpty == false) ? cleanHost : nil,
                label: (cleanLabel?.isEmpty == false) ? cleanLabel : nil,
                ttlSeconds: ttlSeconds
            )
        )
        let req = try makeRequest(
            method: "POST",
            path: "/api/pairing/codes",
            body: body,
            contentType: "application/json",
            timeout: 10
        )
        return try await performJSON(req, as: PairingCodeResponse.self)
    }

    public func listPairedDevices() async throws -> [PairedDevice] {
        let req = try makeRequest(method: "GET", path: "/api/auth/tokens", timeout: 10)
        let res = try await performJSON(req, as: AuthTokensListResponse.self)
        return res.tokens
    }

    public func revokePairedDevice(id: String) async throws {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(method: "DELETE", path: "/api/auth/tokens/\(encodedId)", timeout: 10)
        _ = try await performRaw(req)
    }

    // MARK: - Bootstrap, Sync & Pagination

    public func bootstrap(messagesLimit: Int = 50) async throws -> BootstrapResponse {
        let req = try makeRequest(
            method: "GET",
            path: "/api/bootstrap",
            queryItems: [URLQueryItem(name: "messagesLimit", value: String(messagesLimit))]
        )
        return try await performJSON(req, as: BootstrapResponse.self)
    }

    public func sync(since: Int, limit: Int = 200) async throws -> SyncResponse {
        let req = try makeRequest(
            method: "GET",
            path: "/api/sync",
            queryItems: [
                URLQueryItem(name: "since", value: String(max(0, since))),
                URLQueryItem(name: "limit", value: String(limit)),
            ]
        )
        return try await performJSON(req, as: SyncResponse.self)
    }

    public func fetchMessages(
        threadId: String,
        before: String? = nil,
        after: String? = nil,
        limit: Int = 50
    ) async throws -> MessagesPageResponse {
        var query = [URLQueryItem(name: "limit", value: String(limit))]
        if let before, !before.isEmpty {
            query.append(URLQueryItem(name: "before", value: before))
        } else if let after, !after.isEmpty {
            query.append(URLQueryItem(name: "after", value: after))
        }
        let encodedId = threadId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? threadId
        let req = try makeRequest(method: "GET", path: "/api/threads/\(encodedId)/messages", queryItems: query)
        return try await performJSON(req, as: MessagesPageResponse.self)
    }

    // MARK: - Messaging & Threads

    public func sendMessage(
        threadId: String,
        text: String,
        attachments: [AttachmentItem] = [],
        clientMsgId: String = UUID().uuidString,
        lang: String? = nil,
        mode: MessageSendMode = .queue
    ) async throws -> SendMessageResponse {
        struct Payload: Encodable {
            let text: String
            let attachments: [AttachmentItem]
            let clientMsgId: String
            let lang: String?
            let mode: String
        }
        let encodedId = threadId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? threadId
        let body = try encoder.encode(
            Payload(text: text, attachments: attachments, clientMsgId: clientMsgId, lang: lang, mode: mode.rawValue)
        )
        let req = try makeRequest(
            method: "POST",
            path: "/api/threads/\(encodedId)/messages",
            body: body,
            contentType: "application/json"
        )
        return try await performJSON(req, as: SendMessageResponse.self)
    }

    public func markRead(threadId: String) async throws {
        let encodedId = threadId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? threadId
        let req = try makeRequest(method: "POST", path: "/api/threads/\(encodedId)/read", body: Data("{}".utf8), contentType: "application/json")
        _ = try await performRaw(req)
    }

    public func clearThread(threadId: String) async throws {
        let encodedId = threadId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? threadId
        let req = try makeRequest(method: "POST", path: "/api/threads/\(encodedId)/clear", body: Data("{}".utf8), contentType: "application/json")
        _ = try await performRaw(req)
    }

    // MARK: - Bots & Groups

    public func createBot(_ input: BotCreateRequest) async throws -> BotMutationResponse {
        let body = try encoder.encode(input)
        let req = try makeRequest(method: "POST", path: "/api/bots", body: body, contentType: "application/json")
        return try await performJSON(req, as: BotMutationResponse.self)
    }

    public func createGroup(_ input: GroupCreateRequest) async throws -> BotMutationResponse {
        let body = try encoder.encode(input)
        let req = try makeRequest(method: "POST", path: "/api/groups", body: body, contentType: "application/json")
        return try await performJSON(req, as: BotMutationResponse.self)
    }

    public func updateBot(id: String, patch: BotUpdatePatch) async throws -> BotMutationResponse {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let body = try encoder.encode(patch)
        let req = try makeRequest(method: "PATCH", path: "/api/bots/\(encodedId)", body: body, contentType: "application/json")
        return try await performJSON(req, as: BotMutationResponse.self)
    }

    public func uploadBotAvatar(id: String, dataUrl: String) async throws -> BotMutationResponse {
        struct Payload: Encodable { let dataUrl: String }
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let body = try encoder.encode(Payload(dataUrl: dataUrl))
        let req = try makeRequest(method: "POST", path: "/api/bots/\(encodedId)/avatar", body: body, contentType: "application/json", timeout: 30)
        return try await performJSON(req, as: BotMutationResponse.self)
    }

    public func deleteBotAvatar(id: String) async throws -> BotMutationResponse {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(method: "DELETE", path: "/api/bots/\(encodedId)/avatar")
        return try await performJSON(req, as: BotMutationResponse.self)
    }

    public func deleteBot(id: String) async throws {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(method: "DELETE", path: "/api/bots/\(encodedId)")
        _ = try await performRaw(req)
    }

    public func resetBotSession(id: String) async throws -> BotMutationResponse {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(method: "POST", path: "/api/bots/\(encodedId)/reset", body: Data("{}".utf8), contentType: "application/json")
        return try await performJSON(req, as: BotMutationResponse.self)
    }

    public func listBotSessions(botId: String) async throws -> [BotSession] {
        let encodedId = botId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? botId
        let req = try makeRequest(method: "GET", path: "/api/bots/\(encodedId)/sessions")
        let res = try await performJSON(req, as: BotSessionsResponse.self)
        return res.sessions
    }

    public func createNewBotSession(botId: String) async throws -> CreateSessionResponse {
        let encodedId = botId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? botId
        let req = try makeRequest(method: "POST", path: "/api/bots/\(encodedId)/sessions", body: Data("{}".utf8), contentType: "application/json")
        return try await performJSON(req, as: CreateSessionResponse.self)
    }

    public func activateBotSession(botId: String, sessionId: String) async throws -> ActivateSessionResponse {
        let encodedBot = botId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? botId
        let encodedSess = sessionId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? sessionId
        let req = try makeRequest(method: "POST", path: "/api/bots/\(encodedBot)/sessions/\(encodedSess)/activate", body: Data("{}".utf8), contentType: "application/json")
        return try await performJSON(req, as: ActivateSessionResponse.self)
    }

    public func deleteBotSession(botId: String, sessionId: String) async throws {
        let encodedBot = botId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? botId
        let encodedSess = sessionId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? sessionId
        let req = try makeRequest(method: "DELETE", path: "/api/bots/\(encodedBot)/sessions/\(encodedSess)")
        _ = try await performRaw(req)
    }

    public func restartSidecar() async throws {
        let req = try makeRequest(method: "POST", path: "/api/system/restart", body: Data("{}".utf8), contentType: "application/json")
        _ = try await performRaw(req)
    }

    // MARK: - Uploads, Media, Permissions & Runs

    /// Native raw binary upload using POST /api/uploads?name=...
    public func uploadBinary(data: Data, filename: String, mimeType: String) async throws -> AttachmentItem {
        let cleanMime = mimeType.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? "application/octet-stream"
            : mimeType
        let req = try makeRequest(
            method: "POST",
            path: "/api/uploads",
            queryItems: [URLQueryItem(name: "name", value: filename)],
            body: data,
            contentType: cleanMime,
            timeout: 60
        )
        let res = try await performJSON(req, as: UploadResponse.self)
        return res.attachment
    }

    public func fetchMediaData(absPath: String) async throws -> Data {
        let req = try makeRequest(
            method: "GET",
            path: "/api/media",
            queryItems: [URLQueryItem(name: "path", value: absPath)],
            timeout: 30
        )
        let (data, _) = try await performRaw(req)
        return data
    }

    public func fetchAvatarData(avatarPath: String) async throws -> Data {
        let req = try makeRequest(method: "GET", path: avatarPath, timeout: 15)
        let (data, _) = try await performRaw(req)
        return data
    }

    public func resolvePermission(
        id: String,
        optionId: String?,
        cancelled: Bool,
        remember: Bool = false,
        scope: String = "global"
    ) async throws {
        struct Payload: Encodable {
            let optionId: String?
            let cancelled: Bool
            let remember: Bool
            let scope: String
        }
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let body = try encoder.encode(
            Payload(optionId: optionId, cancelled: cancelled, remember: remember, scope: scope)
        )
        let req = try makeRequest(method: "POST", path: "/api/permissions/\(encodedId)", body: body, contentType: "application/json")
        _ = try await performRaw(req)
    }

    public func fetchPermissionGrants() async throws -> [PermissionGrant] {
        let req = try makeRequest(method: "GET", path: "/api/settings/permission-grants", timeout: 10)
        let res = try await performJSON(req, as: PermissionGrantsResponse.self)
        return res.grants
    }

    public func deletePermissionGrant(id: String) async throws {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(method: "DELETE", path: "/api/settings/permission-grants/\(encodedId)", timeout: 10)
        _ = try await performRaw(req)
    }

    public func clearPermissionGrants() async throws {
        let req = try makeRequest(method: "DELETE", path: "/api/settings/permission-grants", timeout: 10)
        _ = try await performRaw(req)
    }

    public func cancelRun(id: String) async throws {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(method: "POST", path: "/api/runs/\(encodedId)/cancel", body: Data("{}".utf8), contentType: "application/json")
        _ = try await performRaw(req)
    }

    public func promoteRun(id: String) async throws {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(method: "POST", path: "/api/runs/\(encodedId)/promote", body: Data("{}".utf8), contentType: "application/json")
        _ = try await performRaw(req)
    }

    public func fetchLocalModels() async throws -> LocalLlmPayload {
        let req = try makeRequest(method: "GET", path: "/api/local/models", timeout: 10)
        return try await performJSON(req, as: LocalLlmPayload.self)
    }

    public func fetchLocalSettings() async throws -> LocalLlmSettingsPayload {
        let req = try makeRequest(method: "GET", path: "/api/settings/local-llm", timeout: 10)
        return try await performJSON(req, as: LocalLlmSettingsPayload.self)
    }

    public func updateLocalSettings(
        preset: String,
        baseUrl: String,
        apiKey: String? = nil,
        clearApiKey: Bool = false
    ) async throws -> LocalLlmSettingsPayload {
        struct Payload: Encodable {
            let preset: String
            let baseUrl: String
            let apiKey: String?
            let clearApiKey: Bool?
        }
        let body = try encoder.encode(
            Payload(
                preset: preset,
                baseUrl: baseUrl,
                apiKey: clearApiKey ? nil : apiKey,
                clearApiKey: clearApiKey ? true : nil
            )
        )
        let req = try makeRequest(
            method: "PATCH",
            path: "/api/settings/local-llm",
            body: body,
            contentType: "application/json",
            timeout: 12
        )
        return try await performJSON(req, as: LocalLlmSettingsPayload.self)
    }

    public func fetchAcpProxySettings() async throws -> AcpProxyState {
        let req = try makeRequest(method: "GET", path: "/api/settings/acp-proxy", timeout: 10)
        return try await performJSON(req, as: AcpProxyState.self)
    }

    public func updateAcpProxySettings(mode: String, customUrl: String? = nil) async throws -> AcpProxyState {
        struct Payload: Encodable {
            let mode: String
            let customUrl: String?
        }
        let body = try encoder.encode(Payload(mode: mode, customUrl: customUrl))
        let req = try makeRequest(
            method: "PATCH",
            path: "/api/settings/acp-proxy",
            body: body,
            contentType: "application/json",
            timeout: 12
        )
        return try await performJSON(req, as: AcpProxyState.self)
    }

    // MARK: - Multi-Provider OpenAI-Compatible Model Groups

    public func fetchModelProviders() async throws -> ModelProvidersResponse {
        let req = try makeRequest(method: "GET", path: "/api/settings/providers", timeout: 12)
        return try await performJSON(req, as: ModelProvidersResponse.self)
    }

    public func createModelProvider(
        name: String,
        preset: String,
        baseUrl: String,
        apiKey: String?,
        manualModels: [String] = []
    ) async throws -> ModelProviderMutationResponse {
        struct Payload: Encodable {
            let name: String
            let preset: String
            let baseUrl: String
            let apiKey: String?
            let manualModels: [String]
        }
        let body = try encoder.encode(
            Payload(
                name: name,
                preset: preset,
                baseUrl: baseUrl,
                apiKey: apiKey,
                manualModels: manualModels
            )
        )
        let req = try makeRequest(
            method: "POST",
            path: "/api/settings/providers",
            body: body,
            contentType: "application/json",
            timeout: 15
        )
        return try await performJSON(req, as: ModelProviderMutationResponse.self)
    }

    public func updateModelProvider(
        id: String,
        name: String,
        preset: String,
        baseUrl: String,
        apiKey: String?,
        clearApiKey: Bool = false,
        enabled: Bool = true,
        manualModels: [String] = []
    ) async throws -> ModelProviderMutationResponse {
        struct Payload: Encodable {
            let name: String
            let preset: String
            let baseUrl: String
            let apiKey: String?
            let clearApiKey: Bool?
            let enabled: Bool
            let manualModels: [String]
        }
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let body = try encoder.encode(
            Payload(
                name: name,
                preset: preset,
                baseUrl: baseUrl,
                apiKey: clearApiKey ? nil : apiKey,
                clearApiKey: clearApiKey ? true : nil,
                enabled: enabled,
                manualModels: manualModels
            )
        )
        let req = try makeRequest(
            method: "PATCH",
            path: "/api/settings/providers/\(encodedId)",
            body: body,
            contentType: "application/json",
            timeout: 15
        )
        return try await performJSON(req, as: ModelProviderMutationResponse.self)
    }

    public func deleteModelProvider(id: String) async throws -> ModelProviderMutationResponse {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(method: "DELETE", path: "/api/settings/providers/\(encodedId)", timeout: 12)
        return try await performJSON(req, as: ModelProviderMutationResponse.self)
    }

    // MARK: - Grok Bot Guided Import

    public func fetchGrokImportPrompt(lang: String) async throws -> GrokImportPromptResponse {
        let query = [URLQueryItem(name: "lang", value: lang == "zh" ? "zh" : "en")]
        let req = try makeRequest(method: "GET", path: "/api/import/grok/prompt", queryItems: query, timeout: 12)
        return try await performJSON(req, as: GrokImportPromptResponse.self)
    }

    public func previewGrokImport(
        rawText: String,
        filename: String? = nil,
        lang: String
    ) async throws -> GrokImportPreviewResponse {
        struct Payload: Encodable {
            let rawText: String
            let filename: String?
            let lang: String
        }
        let body = try encoder.encode(Payload(rawText: rawText, filename: filename, lang: lang))
        let req = try makeRequest(
            method: "POST",
            path: "/api/import/grok/preview",
            body: body,
            contentType: "application/json",
            timeout: 20
        )
        return try await performJSON(req, as: GrokImportPreviewResponse.self)
    }

    public func commitGrokImport(items: [GrokImportItem]) async throws -> GrokImportCommitResponse {
        struct Payload: Encodable {
            let items: [GrokImportItem]
        }
        let body = try encoder.encode(Payload(items: items))
        let req = try makeRequest(
            method: "POST",
            path: "/api/import/grok/commit",
            body: body,
            contentType: "application/json",
            timeout: 25
        )
        return try await performJSON(req, as: GrokImportCommitResponse.self)
    }

    // MARK: - Scheduled Jobs (v0.5.0)

    public func listScheduledJobs(botId: String? = nil) async throws -> ScheduledJobsListResponse {
        let query = botId.map { [URLQueryItem(name: "botId", value: $0)] } ?? []
        let req = try makeRequest(method: "GET", path: "/api/jobs", queryItems: query, timeout: 12)
        return try await performJSON(req, as: ScheduledJobsListResponse.self)
    }

    public func createScheduledJob(_ input: ScheduledJobInput) async throws -> ScheduledJobMutationResponse {
        let body = try encoder.encode(input)
        let req = try makeRequest(method: "POST", path: "/api/jobs", body: body, contentType: "application/json", timeout: 15)
        return try await performJSON(req, as: ScheduledJobMutationResponse.self)
    }

    public func updateScheduledJob(id: String, patch: ScheduledJobInput) async throws -> ScheduledJobMutationResponse {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let body = try encoder.encode(patch)
        let req = try makeRequest(method: "PATCH", path: "/api/jobs/\(encodedId)", body: body, contentType: "application/json", timeout: 15)
        return try await performJSON(req, as: ScheduledJobMutationResponse.self)
    }

    public func deleteScheduledJob(id: String) async throws -> ScheduledJobMutationResponse {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(method: "DELETE", path: "/api/jobs/\(encodedId)", timeout: 12)
        return try await performJSON(req, as: ScheduledJobMutationResponse.self)
    }

    public func runScheduledJobNow(id: String) async throws -> ScheduledJobRunNowResponse {
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(method: "POST", path: "/api/jobs/\(encodedId)/run", timeout: 15)
        return try await performJSON(req, as: ScheduledJobRunNowResponse.self)
    }

    public func listScheduledJobRuns(jobId: String? = nil, limit: Int = 30) async throws -> ScheduledJobRunsResponse {
        if let jobId, !jobId.isEmpty {
            let encodedId = jobId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? jobId
            let req = try makeRequest(
                method: "GET",
                path: "/api/jobs/\(encodedId)/runs",
                queryItems: [URLQueryItem(name: "limit", value: "\(limit)")],
                timeout: 12
            )
            return try await performJSON(req, as: ScheduledJobRunsResponse.self)
        }
        let req = try makeRequest(
            method: "GET",
            path: "/api/job-runs",
            queryItems: [URLQueryItem(name: "limit", value: "\(limit)")],
            timeout: 12
        )
        return try await performJSON(req, as: ScheduledJobRunsResponse.self)
    }

    public func convertBotRoutines(botId: String) async throws -> ConvertRoutinesResponse {
        let encodedId = botId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? botId
        let req = try makeRequest(method: "POST", path: "/api/bots/\(encodedId)/routines/convert", timeout: 15)
        return try await performJSON(req, as: ConvertRoutinesResponse.self)
    }

    public func resolveScheduledJobApproval(id: String, decision: String) async throws -> ScheduledJobApprovalResolveResponse {
        struct Payload: Encodable { let decision: String }
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let body = try encoder.encode(Payload(decision: decision))
        let req = try makeRequest(
            method: "POST",
            path: "/api/jobs/approvals/\(encodedId)/resolve",
            body: body,
            contentType: "application/json",
            timeout: 15
        )
        return try await performJSON(req, as: ScheduledJobApprovalResolveResponse.self)
    }
}
