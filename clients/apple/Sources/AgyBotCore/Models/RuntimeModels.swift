import Foundation

public enum MessageSendMode: String, Codable, Sendable, Equatable {
    case queue
    case interrupt
}

public struct ActiveRun: Codable, Sendable, Equatable, Identifiable, Hashable {
    public var id: String { runId }
    public let runId: String
    public var threadId: String
    public var botId: String?
    public var botName: String?
    public var userMessageId: String?
    public var promptPreview: String?
    public var status: String
    public var label: String?
    public var toolCalls: [ToolCallSummary]
    public var thinking: String
    public var steps: [ReasoningStep]
    public var partialText: String
    public var model: String?
    public var startedAt: Double?
    public var active: Bool

    public init(
        runId: String,
        threadId: String,
        botId: String? = nil,
        botName: String? = nil,
        userMessageId: String? = nil,
        promptPreview: String? = nil,
        status: String = "thinking",
        label: String? = nil,
        toolCalls: [ToolCallSummary] = [],
        thinking: String = "",
        steps: [ReasoningStep] = [],
        partialText: String = "",
        model: String? = nil,
        startedAt: Double? = nil,
        active: Bool = true
    ) {
        self.runId = runId
        self.threadId = threadId
        self.botId = botId
        self.botName = botName
        self.userMessageId = userMessageId
        self.promptPreview = promptPreview
        self.status = status
        self.label = label
        self.toolCalls = toolCalls
        self.thinking = thinking
        self.steps = steps
        self.partialText = partialText
        self.model = model
        self.startedAt = startedAt
        self.active = active
    }

    enum CodingKeys: String, CodingKey {
        case runId, id, threadId, botId, botName, userMessageId, promptPreview, status, label
        case toolCalls, thinking, steps, partialText, model, startedAt, active
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        runId = (try? c.decode(String.self, forKey: .runId))
            ?? (try? c.decode(String.self, forKey: .id))
            ?? UUID().uuidString
        threadId = (try? c.decode(String.self, forKey: .threadId)) ?? ""
        botId = try? c.decodeIfPresent(String.self, forKey: .botId)
        botName = try? c.decodeIfPresent(String.self, forKey: .botName)
        userMessageId = try? c.decodeIfPresent(String.self, forKey: .userMessageId)
        promptPreview = try? c.decodeIfPresent(String.self, forKey: .promptPreview)
        status = (try? c.decode(String.self, forKey: .status)) ?? "thinking"
        label = try? c.decodeIfPresent(String.self, forKey: .label)
        toolCalls = (try? c.decode([ToolCallSummary].self, forKey: .toolCalls)) ?? []
        thinking = (try? c.decode(String.self, forKey: .thinking)) ?? ""
        steps = (try? c.decode([ReasoningStep].self, forKey: .steps)) ?? []
        partialText = (try? c.decode(String.self, forKey: .partialText)) ?? ""
        model = try? c.decodeIfPresent(String.self, forKey: .model)
        startedAt = try? c.decodeIfPresent(Double.self, forKey: .startedAt)
        let st = status.lowercased()
        let terminal = st == "done" || st == "error" || st == "cancelled"
        active = (try? c.decode(Bool.self, forKey: .active)) ?? !terminal
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(runId, forKey: .runId)
        try c.encode(threadId, forKey: .threadId)
        try c.encodeIfPresent(botId, forKey: .botId)
        try c.encodeIfPresent(botName, forKey: .botName)
        try c.encodeIfPresent(userMessageId, forKey: .userMessageId)
        try c.encodeIfPresent(promptPreview, forKey: .promptPreview)
        try c.encode(status, forKey: .status)
        try c.encodeIfPresent(label, forKey: .label)
        try c.encode(toolCalls, forKey: .toolCalls)
        try c.encode(thinking, forKey: .thinking)
        try c.encode(steps, forKey: .steps)
        try c.encode(partialText, forKey: .partialText)
        try c.encodeIfPresent(model, forKey: .model)
        try c.encodeIfPresent(startedAt, forKey: .startedAt)
        try c.encode(active, forKey: .active)
    }

    public var isQueued: Bool {
        status.lowercased() == "queued"
    }

    public var isTerminal: Bool {
        let st = status.lowercased()
        return !active || st == "done" || st == "error" || st == "cancelled"
    }
}

public struct PermissionOption: Codable, Sendable, Equatable, Identifiable, Hashable {
    public var id: String { optionId }
    public let optionId: String
    public var name: String
    public var kind: String?

    public init(optionId: String, name: String, kind: String? = nil) {
        self.optionId = optionId
        self.name = name
        self.kind = kind
    }

    enum CodingKeys: String, CodingKey {
        case optionId, id, name, label, kind
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        optionId = (try? c.decode(String.self, forKey: .optionId))
            ?? (try? c.decode(String.self, forKey: .id))
            ?? "allow_once"
        name = (try? c.decode(String.self, forKey: .name))
            ?? (try? c.decode(String.self, forKey: .label))
            ?? optionId
        kind = try? c.decodeIfPresent(String.self, forKey: .kind)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(optionId, forKey: .optionId)
        try c.encode(name, forKey: .name)
        try c.encodeIfPresent(kind, forKey: .kind)
    }

    public var isDestructiveOrReject: Bool {
        let combined = "\(kind ?? "") \(optionId)".lowercased()
        return combined.contains("reject") || combined.contains("deny") || combined.contains("cancel")
    }

    public var isAlwaysAllow: Bool {
        guard !isDestructiveOrReject else { return false }
        let combined = "\(kind ?? "") \(optionId)".lowercased()
        return combined.contains("allow_always")
    }
}

public struct PermissionGrantPreview: Codable, Sendable, Equatable, Hashable {
    public var signature: String
    public var displayLabel: String
    public var matchKind: String

    public init(signature: String, displayLabel: String, matchKind: String = "cmd") {
        self.signature = signature
        self.displayLabel = displayLabel
        self.matchKind = matchKind
    }
}

public struct PermissionGrant: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var signature: String
    public var scope: String
    public var scopeId: String
    public var toolName: String
    public var displayLabel: String
    public var matchKind: String
    public var sampleDetail: String
    public var hitCount: Int
    public var createdAt: String
    public var lastUsedAt: String?

    public init(
        id: String,
        signature: String,
        scope: String = "global",
        scopeId: String = "",
        toolName: String = "",
        displayLabel: String,
        matchKind: String = "cmd",
        sampleDetail: String = "",
        hitCount: Int = 0,
        createdAt: String = "",
        lastUsedAt: String? = nil
    ) {
        self.id = id
        self.signature = signature
        self.scope = scope
        self.scopeId = scopeId
        self.toolName = toolName
        self.displayLabel = displayLabel
        self.matchKind = matchKind
        self.sampleDetail = sampleDetail
        self.hitCount = hitCount
        self.createdAt = createdAt
        self.lastUsedAt = lastUsedAt
    }
}

public struct PermissionGrantsResponse: Codable, Sendable, Equatable {
    public var grants: [PermissionGrant]

    public init(grants: [PermissionGrant] = []) {
        self.grants = grants
    }
}

public struct SSEPermissionAutoGrantedPayload: Codable, Sendable, Equatable {
    public var runId: String?
    public var threadId: String?
    public var botId: String?
    public var botName: String?
    public var grantId: String?
    public var signature: String?
    public var displayLabel: String?
    public var optionId: String?
    public var hitCount: Int?
    public var lastUsedAt: String?
}

public struct PermissionToolCall: Codable, Sendable, Equatable, Hashable {
    public var title: String?
    public var name: String?
    public var kind: String?
    public var rawInputText: String?

    public init(title: String? = nil, name: String? = nil, kind: String? = nil, rawInputText: String? = nil) {
        self.title = title
        self.name = name
        self.kind = kind
        self.rawInputText = rawInputText
    }

    enum CodingKeys: String, CodingKey {
        case title, name, kind, rawInput
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        title = try? c.decodeIfPresent(String.self, forKey: .title)
        name = try? c.decodeIfPresent(String.self, forKey: .name)
        kind = try? c.decodeIfPresent(String.self, forKey: .kind)
        if let rawVal = try? c.decodeIfPresent(AnyJSONValue.self, forKey: .rawInput) {
            rawInputText = rawVal.prettyString
        } else {
            rawInputText = nil
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(title, forKey: .title)
        try c.encodeIfPresent(name, forKey: .name)
        try c.encodeIfPresent(kind, forKey: .kind)
        try c.encodeIfPresent(rawInputText, forKey: .rawInput)
    }
}

public struct PendingPermission: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var runId: String?
    public var threadId: String
    public var botId: String?
    public var botName: String?
    public var title: String?
    public var kind: String?
    public var toolCall: PermissionToolCall?
    public var options: [PermissionOption]
    public var grantPreview: PermissionGrantPreview?
    public var createdAt: Double?

    public init(
        id: String,
        runId: String? = nil,
        threadId: String,
        botId: String? = nil,
        botName: String? = nil,
        title: String? = nil,
        kind: String? = nil,
        toolCall: PermissionToolCall? = nil,
        options: [PermissionOption] = [],
        grantPreview: PermissionGrantPreview? = nil,
        createdAt: Double? = nil
    ) {
        self.id = id
        self.runId = runId
        self.threadId = threadId
        self.botId = botId
        self.botName = botName
        self.title = title
        self.kind = kind
        self.toolCall = toolCall
        self.options = options
        self.grantPreview = grantPreview
        self.createdAt = createdAt
    }

    public var displayTitle: String {
        let t = (toolCall?.title ?? toolCall?.name ?? title ?? "Tool Permission")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? "Tool Permission" : t
    }

    public var displayKind: String {
        toolCall?.kind ?? kind ?? "tool"
    }
}

public enum AnyJSONValue: Codable, Sendable, Equatable, Hashable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case object([String: AnyJSONValue])
    case array([AnyJSONValue])
    case null

    public init(from decoder: any Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let b = try? container.decode(Bool.self) {
            self = .bool(b)
        } else if let n = try? container.decode(Double.self) {
            self = .number(n)
        } else if let s = try? container.decode(String.self) {
            self = .string(s)
        } else if let arr = try? container.decode([AnyJSONValue].self) {
            self = .array(arr)
        } else if let obj = try? container.decode([String: AnyJSONValue].self) {
            self = .object(obj)
        } else {
            self = .null
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let s): try container.encode(s)
        case .number(let n): try container.encode(n)
        case .bool(let b): try container.encode(b)
        case .object(let o): try container.encode(o)
        case .array(let a): try container.encode(a)
        case .null: try container.encodeNil()
        }
    }

    public var prettyString: String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        if let data = try? encoder.encode(self), let str = String(data: data, encoding: .utf8) {
            return str
        }
        return ""
    }
}

public struct PairedDevice: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var name: String
    public var platform: String
    public var tokenPrefix: String
    public var createdAt: String
    public var lastSeenAt: String?
    public var revokedAt: String?
    public var active: Bool
}

public struct AuthContextPayload: Codable, Sendable, Equatable {
    public var mode: String
    public var isLocalHost: Bool
    public var authenticated: Bool
    public var via: String?
    public var device: PairedDevice?
}

public enum SidecarOrigin: String, Sendable, Equatable {
    case unknown
    case externalPlugin
    case managedBuiltIn
    case remote
}

public struct ContextUsageInfo: Codable, Sendable, Equatable, Hashable {
    public var used: Int
    public var windowSize: Int
    public var percent: Double
    public var inputTokens: Int
    public var cacheReadTokens: Int
    public var outputTokens: Int
    public var source: String

    public init(
        used: Int = 0,
        windowSize: Int = 1_000_000,
        percent: Double = 0,
        inputTokens: Int = 0,
        cacheReadTokens: Int = 0,
        outputTokens: Int = 0,
        source: String = "fresh"
    ) {
        self.used = used
        self.windowSize = windowSize
        self.percent = percent
        self.inputTokens = inputTokens
        self.cacheReadTokens = cacheReadTokens
        self.outputTokens = outputTokens
        self.source = source
    }

    public var fraction: Double {
        guard windowSize > 0 else { return 0 }
        return min(1.0, max(0.0, Double(used) / Double(windowSize)))
    }

    public static func formatTokens(_ count: Int) -> String {
        if count >= 1_000_000 {
            return String(format: "%.1fM", Double(count) / 1_000_000.0)
        }
        if count >= 10_000 {
            return String(format: "%.0fK", Double(count) / 1_000.0)
        }
        if count >= 1_000 {
            return String(format: "%.1fK", Double(count) / 1_000.0)
        }
        return "\(count)"
    }
}

public struct AcpConnectionState: Codable, Sendable, Equatable, Hashable {
    public var connected: Bool
    public var pid: Int?
    public var respawnCount: Int?
    public var lastExitReason: String?
    public var lastExitAt: String?
    public var loadedSessionsCount: Int?

    public init(
        connected: Bool = false,
        pid: Int? = nil,
        respawnCount: Int? = nil,
        lastExitReason: String? = nil,
        lastExitAt: String? = nil,
        loadedSessionsCount: Int? = nil
    ) {
        self.connected = connected
        self.pid = pid
        self.respawnCount = respawnCount
        self.lastExitReason = lastExitReason
        self.lastExitAt = lastExitAt
        self.loadedSessionsCount = loadedSessionsCount
    }
}

public struct AcpProxyState: Codable, Sendable, Equatable, Hashable {
    public var mode: String?
    public var customUrl: String?
    public var effectiveUrl: String?
    public var source: String?
    public var detectedUrl: String?
    public var reachable: Bool?

    public init(
        mode: String? = nil,
        customUrl: String? = nil,
        effectiveUrl: String? = nil,
        source: String? = nil,
        detectedUrl: String? = nil,
        reachable: Bool? = nil
    ) {
        self.mode = mode
        self.customUrl = customUrl
        self.effectiveUrl = effectiveUrl
        self.source = source
        self.detectedUrl = detectedUrl
        self.reachable = reachable
    }
}

public struct LocalLlmPresetInfo: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var label: String
    public var defaultUrl: String

    public init(id: String, label: String, defaultUrl: String) {
        self.id = id
        self.label = label
        self.defaultUrl = defaultUrl
    }
}

public struct LocalLlmSettingsPayload: Codable, Sendable, Equatable {
    public var preset: String
    public var baseUrl: String
    public var hasApiKey: Bool
    public var apiKeyMasked: String
    public var presets: [LocalLlmPresetInfo]
    public var localLlm: LocalLlmPayload?

    public init(
        preset: String = "omlx",
        baseUrl: String = "http://127.0.0.1:8000",
        hasApiKey: Bool = false,
        apiKeyMasked: String = "",
        presets: [LocalLlmPresetInfo] = [],
        localLlm: LocalLlmPayload? = nil
    ) {
        self.preset = preset
        self.baseUrl = baseUrl
        self.hasApiKey = hasApiKey
        self.apiKeyMasked = apiKeyMasked
        self.presets = presets
        self.localLlm = localLlm
    }

    enum CodingKeys: String, CodingKey {
        case preset, baseUrl, hasApiKey, apiKeyMasked, presets, localLlm
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        preset = (try? c.decode(String.self, forKey: .preset)) ?? "omlx"
        baseUrl = (try? c.decode(String.self, forKey: .baseUrl)) ?? "http://127.0.0.1:8000"
        hasApiKey = (try? c.decode(Bool.self, forKey: .hasApiKey)) ?? false
        apiKeyMasked = (try? c.decode(String.self, forKey: .apiKeyMasked)) ?? ""
        presets = (try? c.decode([LocalLlmPresetInfo].self, forKey: .presets)) ?? []
        localLlm = try? c.decodeIfPresent(LocalLlmPayload.self, forKey: .localLlm)
    }
}

public struct BotSession: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var botId: String
    public var title: String
    public var agyConversationId: String?
    public var isActive: Bool
    public var messageCount: Int
    public var lastPreview: String
    public var contextUsed: Int
    public var contextWindow: Int
    public var createdAt: String
    public var updatedAt: String
    /// Local-only snapshot used when talking to legacy v0.2.3 hosts lacking server-side bot_sessions.
    public var archivedMessages: [ChatMessage]?

    public init(
        id: String,
        botId: String,
        title: String = "",
        agyConversationId: String? = nil,
        isActive: Bool = false,
        messageCount: Int = 0,
        lastPreview: String = "",
        contextUsed: Int = 0,
        contextWindow: Int = 0,
        createdAt: String = "",
        updatedAt: String = "",
        archivedMessages: [ChatMessage]? = nil
    ) {
        self.id = id
        self.botId = botId
        self.title = title
        self.agyConversationId = agyConversationId
        self.isActive = isActive
        self.messageCount = messageCount
        self.lastPreview = lastPreview
        self.contextUsed = contextUsed
        self.contextWindow = contextWindow
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.archivedMessages = archivedMessages
    }
}

public struct BotSessionsResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var botId: String?
    public var sessions: [BotSession]
}

public struct CreateSessionResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var session: BotSession?
    public var previousSession: BotSession?
    public var entity: Entity?
    public var reusedEmpty: Bool?
}

public struct ActivateSessionResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var session: BotSession?
    public var entity: Entity?
    public var messages: [ChatMessage]?
}

public struct HealthResponse: Codable, Sendable, Equatable {
    public var ok: Bool
    public var version: String?
    public var buildCommit: String?
    public var builtAt: String?
    public var protocolVersion: Int?
    public var serverInstanceId: String?
    public var capabilities: [String]?
    public var authMode: String?
    public var authRequired: Bool?
    public var authenticated: Bool?
    public var isLocalHost: Bool?
    public var pid: Int?
    public var cloudEngine: String?
    public var acpAvailable: Bool?
    public var acpBin: String?
    public var acpProxy: AcpProxyState?
    public var acpConnection: AcpConnectionState?
    public var localSettings: LocalLlmSettingsPayload?
    public var sseClients: Int?
    public var mockEngine: Bool?
    public var activeRunsCount: Int?
    public var pendingPermissionsCount: Int?

    public var formattedVersion: String? {
        guard let ver = version?.trimmingCharacters(in: .whitespacesAndNewlines), !ver.isEmpty else {
            return nil
        }
        if let commit = buildCommit?.trimmingCharacters(in: .whitespacesAndNewlines), !commit.isEmpty {
            return "v\(ver) (\(commit))"
        }
        return "v\(ver)"
    }
}

public struct ThreadMeta: Codable, Sendable, Equatable {
    public var totalCount: Int
    public var hasMoreBefore: Bool
    public var oldestCursor: String?
    public var newestCursor: String?
    public var latestSeq: Int

    public init(
        totalCount: Int = 0,
        hasMoreBefore: Bool = false,
        oldestCursor: String? = nil,
        newestCursor: String? = nil,
        latestSeq: Int = 0
    ) {
        self.totalCount = totalCount
        self.hasMoreBefore = hasMoreBefore
        self.oldestCursor = oldestCursor
        self.newestCursor = newestCursor
        self.latestSeq = latestSeq
    }
}

public struct ModelProviderConfig: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var name: String
    public var preset: String
    public var baseUrl: String
    public var hasApiKey: Bool
    public var apiKeyMasked: String
    public var enabled: Bool
    public var manualModels: [String]

    public init(
        id: String,
        name: String,
        preset: String = "custom",
        baseUrl: String = "http://127.0.0.1:8000",
        hasApiKey: Bool = false,
        apiKeyMasked: String = "",
        enabled: Bool = true,
        manualModels: [String] = []
    ) {
        self.id = id
        self.name = name
        self.preset = preset
        self.baseUrl = baseUrl
        self.hasApiKey = hasApiKey
        self.apiKeyMasked = apiKeyMasked
        self.enabled = enabled
        self.manualModels = manualModels
    }

    enum CodingKeys: String, CodingKey {
        case id, name, preset, baseUrl, hasApiKey, apiKeyMasked, enabled, manualModels
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = (try? c.decode(String.self, forKey: .name)) ?? id
        preset = (try? c.decode(String.self, forKey: .preset)) ?? "custom"
        baseUrl = (try? c.decode(String.self, forKey: .baseUrl)) ?? "http://127.0.0.1:8000"
        hasApiKey = (try? c.decode(Bool.self, forKey: .hasApiKey)) ?? false
        apiKeyMasked = (try? c.decode(String.self, forKey: .apiKeyMasked)) ?? ""
        enabled = (try? c.decode(Bool.self, forKey: .enabled)) ?? true
        manualModels = (try? c.decode([String].self, forKey: .manualModels)) ?? []
    }
}

public struct ModelProviderProbeResult: Codable, Sendable, Equatable, Identifiable, Hashable {
    public var id: String { providerId }
    public let providerId: String
    public var providerName: String
    public var preset: String
    public var baseUrl: String
    public var enabled: Bool
    public var ok: Bool
    public var models: [LocalModelItem]
    public var error: String?

    enum CodingKeys: String, CodingKey {
        case providerId, providerName, preset, baseUrl, enabled, ok, models, error
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        providerId = (try? c.decode(String.self, forKey: .providerId)) ?? "default"
        providerName = (try? c.decode(String.self, forKey: .providerName)) ?? providerId
        preset = (try? c.decode(String.self, forKey: .preset)) ?? "custom"
        baseUrl = (try? c.decode(String.self, forKey: .baseUrl)) ?? ""
        enabled = (try? c.decode(Bool.self, forKey: .enabled)) ?? true
        ok = (try? c.decode(Bool.self, forKey: .ok)) ?? false
        models = (try? c.decode([LocalModelItem].self, forKey: .models)) ?? []
        error = try? c.decodeIfPresent(String.self, forKey: .error)
    }
}

public struct ModelProvidersResponse: Codable, Sendable, Equatable {
    public var providers: [ModelProviderConfig]
    public var presets: [LocalLlmPresetInfo]?
    public var localLlm: LocalLlmPayload?
}

public struct ModelProviderMutationResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var provider: ModelProviderConfig?
    public var probe: ModelProviderProbeResult?
    public var providers: [ModelProviderConfig]?
    public var localLlm: LocalLlmPayload?
}

public struct LocalModelItem: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var modelId: String?
    public var label: String?
    public var providerId: String?
    public var providerName: String?
    public var modelType: String?
    public var maxModelLen: Int?

    public init(
        id: String,
        modelId: String? = nil,
        label: String? = nil,
        providerId: String? = nil,
        providerName: String? = nil,
        modelType: String? = nil,
        maxModelLen: Int? = nil
    ) {
        self.id = id
        self.modelId = modelId
        self.label = label
        self.providerId = providerId
        self.providerName = providerName
        self.modelType = modelType
        self.maxModelLen = maxModelLen
    }

    public var rawModelId: String {
        if let m = modelId?.trimmingCharacters(in: .whitespacesAndNewlines), !m.isEmpty {
            return m
        }
        if let sep = id.range(of: "::") {
            return String(id[sep.upperBound...])
        }
        return id
    }

    public var displayName: String {
        let l = (label ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return l.isEmpty ? rawModelId : l
    }
}

public struct AcpModelInfo: Codable, Sendable, Equatable, Identifiable, Hashable {
    public var id: String { modelId }
    public let modelId: String
    public var name: String

    public init(modelId: String, name: String? = nil) {
        self.modelId = modelId
        self.name = (name?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false) ? name! : modelId
    }

    enum CodingKeys: String, CodingKey {
        case modelId, id, name, label
    }

    public init(from decoder: any Decoder) throws {
        if let single = try? decoder.singleValueContainer(), let raw = try? single.decode(String.self) {
            self.modelId = raw
            self.name = AcpModelCatalog.displayLabel(for: raw)
            return
        }
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let mid = (try? c.decode(String.self, forKey: .modelId))
            ?? (try? c.decode(String.self, forKey: .id))
            ?? ""
        self.modelId = mid
        let rawName = (try? c.decode(String.self, forKey: .name))
            ?? (try? c.decode(String.self, forKey: .label))
            ?? ""
        self.name = rawName.isEmpty ? AcpModelCatalog.displayLabel(for: mid) : rawName
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(modelId, forKey: .modelId)
        try c.encode(name, forKey: .name)
    }
}

public struct LocalLlmPayload: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var baseUrl: String?
    public var preset: String?
    public var models: [LocalModelItem]?
    public var providers: [ModelProviderProbeResult]?
    public var error: String?
}

public struct LocalToolDescriptor: Codable, Sendable, Equatable, Identifiable, Hashable {
    public var id: String { name }
    public var name: String
    public var kind: String
    public var requiresApproval: Bool

    public init(name: String, kind: String, requiresApproval: Bool = false) {
        self.name = name
        self.kind = kind
        self.requiresApproval = requiresApproval
    }
}

public struct LocalToolsCatalog: Codable, Sendable, Equatable {
    public var readOnly: [LocalToolDescriptor]
    public var engineering: [LocalToolDescriptor]
    public var unsupportedModelKeys: [String]

    public init(
        readOnly: [LocalToolDescriptor] = [],
        engineering: [LocalToolDescriptor] = [],
        unsupportedModelKeys: [String] = []
    ) {
        self.readOnly = readOnly
        self.engineering = engineering
        self.unsupportedModelKeys = unsupportedModelKeys
    }

    public static func defaultFallback(webSearchAvailable: Bool) -> LocalToolsCatalog {
        var ro: [LocalToolDescriptor] = [
            LocalToolDescriptor(name: "read_file", kind: "read", requiresApproval: false),
            LocalToolDescriptor(name: "list_dir", kind: "read", requiresApproval: false),
            LocalToolDescriptor(name: "find_by_name", kind: "read", requiresApproval: false),
            LocalToolDescriptor(name: "grep_search", kind: "read", requiresApproval: false),
            LocalToolDescriptor(name: "web_fetch_detail", kind: "read", requiresApproval: false),
        ]
        if webSearchAvailable {
            ro.append(LocalToolDescriptor(name: "web_search", kind: "read", requiresApproval: false))
        }
        let eng: [LocalToolDescriptor] = [
            LocalToolDescriptor(name: "write_file", kind: "write", requiresApproval: true),
            LocalToolDescriptor(name: "edit_file", kind: "edit", requiresApproval: true),
            LocalToolDescriptor(name: "run_command", kind: "execute", requiresApproval: true),
        ]
        return LocalToolsCatalog(readOnly: ro, engineering: eng, unsupportedModelKeys: [])
    }
}

public struct BootstrapResponse: Codable, Sendable, Equatable {
    public var version: String?
    public var protocolVersion: Int?
    public var serverInstanceId: String?
    public var syncCursor: Int?
    public var entities: [Entity]
    public var messagesByThread: [String: [ChatMessage]]
    public var threadMeta: [String: ThreadMeta]?
    public var auth: AuthContextPayload?
    public var cloudEngine: String?
    public var acpAvailable: Bool?
    public var acpModels: [AcpModelInfo]?
    public var acpProxy: AcpProxyState?
    public var localWebSearchAvailable: Bool?
    public var localToolsCatalog: LocalToolsCatalog?
    public var localSettings: LocalLlmSettingsPayload?
    public var modelProviders: [ModelProviderConfig]?
    public var localLlm: LocalLlmPayload?
    public var mockEngine: Bool?
    public var activeRuns: [ActiveRun]?
    public var pendingPermissions: [PendingPermission]?
    public var permissionGrants: [PermissionGrant]?
    public var scheduledJobs: [ScheduledJob]?
    public var scheduledJobRuns: [ScheduledJobRun]?
    public var scheduledJobApprovals: [ScheduledJobApproval]?

    public init(
        version: String? = nil,
        protocolVersion: Int? = nil,
        serverInstanceId: String? = nil,
        syncCursor: Int? = nil,
        entities: [Entity],
        messagesByThread: [String: [ChatMessage]],
        threadMeta: [String: ThreadMeta]? = nil,
        auth: AuthContextPayload? = nil,
        cloudEngine: String? = nil,
        acpAvailable: Bool? = nil,
        acpModels: [AcpModelInfo]? = nil,
        localLlm: LocalLlmPayload? = nil,
        mockEngine: Bool? = nil,
        activeRuns: [ActiveRun]? = nil,
        pendingPermissions: [PendingPermission]? = nil,
        permissionGrants: [PermissionGrant]? = nil,
        scheduledJobs: [ScheduledJob]? = nil,
        scheduledJobRuns: [ScheduledJobRun]? = nil,
        scheduledJobApprovals: [ScheduledJobApproval]? = nil
    ) {
        self.version = version
        self.protocolVersion = protocolVersion
        self.serverInstanceId = serverInstanceId
        self.syncCursor = syncCursor
        self.entities = entities
        self.messagesByThread = messagesByThread
        self.threadMeta = threadMeta
        self.auth = auth
        self.cloudEngine = cloudEngine
        self.acpAvailable = acpAvailable
        self.acpModels = acpModels
        self.localLlm = localLlm
        self.mockEngine = mockEngine
        self.activeRuns = activeRuns
        self.pendingPermissions = pendingPermissions
        self.permissionGrants = permissionGrants
        self.scheduledJobs = scheduledJobs
        self.scheduledJobRuns = scheduledJobRuns
        self.scheduledJobApprovals = scheduledJobApprovals
    }

    enum CodingKeys: String, CodingKey {
        case version, protocolVersion, serverInstanceId, syncCursor
        case entities, messagesByThread, threadMeta, auth
        case cloudEngine, acpAvailable, acpModels, acpProxy, localWebSearchAvailable, localToolsCatalog, localSettings, modelProviders, localLlm, mockEngine
        case activeRuns, pendingPermissions, permissionGrants
        case scheduledJobs, scheduledJobRuns, scheduledJobApprovals
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        version = try? c.decodeIfPresent(String.self, forKey: .version)
        protocolVersion = try? c.decodeIfPresent(Int.self, forKey: .protocolVersion)
        serverInstanceId = try? c.decodeIfPresent(String.self, forKey: .serverInstanceId)
        syncCursor = try? c.decodeIfPresent(Int.self, forKey: .syncCursor)
        entities = try c.decode([Entity].self, forKey: .entities)
        messagesByThread = (try? c.decode([String: [ChatMessage]].self, forKey: .messagesByThread)) ?? [:]
        threadMeta = try? c.decodeIfPresent([String: ThreadMeta].self, forKey: .threadMeta)
        auth = try? c.decodeIfPresent(AuthContextPayload.self, forKey: .auth)
        cloudEngine = try? c.decodeIfPresent(String.self, forKey: .cloudEngine)
        acpAvailable = try? c.decodeIfPresent(Bool.self, forKey: .acpAvailable)
        acpModels = try? c.decodeIfPresent([AcpModelInfo].self, forKey: .acpModels)
        acpProxy = try? c.decodeIfPresent(AcpProxyState.self, forKey: .acpProxy)
        localWebSearchAvailable = try? c.decodeIfPresent(Bool.self, forKey: .localWebSearchAvailable)
        localToolsCatalog = try? c.decodeIfPresent(LocalToolsCatalog.self, forKey: .localToolsCatalog)
        localSettings = try? c.decodeIfPresent(LocalLlmSettingsPayload.self, forKey: .localSettings)
        modelProviders = try? c.decodeIfPresent([ModelProviderConfig].self, forKey: .modelProviders)
        localLlm = try? c.decodeIfPresent(LocalLlmPayload.self, forKey: .localLlm)
        mockEngine = try? c.decodeIfPresent(Bool.self, forKey: .mockEngine)
        activeRuns = try? c.decodeIfPresent([ActiveRun].self, forKey: .activeRuns)
        pendingPermissions = try? c.decodeIfPresent([PendingPermission].self, forKey: .pendingPermissions)
        permissionGrants = try? c.decodeIfPresent([PermissionGrant].self, forKey: .permissionGrants)
        scheduledJobs = try? c.decodeIfPresent([ScheduledJob].self, forKey: .scheduledJobs)
        scheduledJobRuns = try? c.decodeIfPresent([ScheduledJobRun].self, forKey: .scheduledJobRuns)
        scheduledJobApprovals = try? c.decodeIfPresent([ScheduledJobApproval].self, forKey: .scheduledJobApprovals)
    }
}

public struct ClearedThreadDelta: Codable, Sendable, Equatable {
    public var threadId: String
    public var clearedSeq: Int
}

public struct SyncResponse: Codable, Sendable, Equatable {
    public var serverInstanceId: String
    public var latestEventId: Int
    public var syncCursor: Int
    public var nextCursor: Int
    public var hasMore: Bool
    public var messages: [ChatMessage]
    public var clearedThreads: [ClearedThreadDelta]
    public var entities: [Entity]
    public var activeRuns: [ActiveRun]
    public var pendingPermissions: [PendingPermission]
    public var permissionGrants: [PermissionGrant]?

    public init(
        serverInstanceId: String,
        latestEventId: Int,
        syncCursor: Int,
        nextCursor: Int,
        hasMore: Bool,
        messages: [ChatMessage],
        clearedThreads: [ClearedThreadDelta],
        entities: [Entity],
        activeRuns: [ActiveRun],
        pendingPermissions: [PendingPermission],
        permissionGrants: [PermissionGrant]? = nil
    ) {
        self.serverInstanceId = serverInstanceId
        self.latestEventId = latestEventId
        self.syncCursor = syncCursor
        self.nextCursor = nextCursor
        self.hasMore = hasMore
        self.messages = messages
        self.clearedThreads = clearedThreads
        self.entities = entities
        self.activeRuns = activeRuns
        self.pendingPermissions = pendingPermissions
        self.permissionGrants = permissionGrants
    }
}

public struct MessagesPageResponse: Codable, Sendable, Equatable {
    public var threadId: String
    public var messages: [ChatMessage]
    public var hasMoreBefore: Bool
    public var hasMoreAfter: Bool
    public var oldestCursor: String?
    public var newestCursor: String?
    public var latestSeq: Int
}

public enum SettingsTab: String, CaseIterable, Sendable, Hashable {
    case appearance
    case models
    case jobs
    case importBots
    case pairing
    case servers
    case general
    case about
}

// MARK: - Scheduled Jobs (v0.5.0)

public struct ScheduledJob: Codable, Sendable, Identifiable, Equatable, Hashable {
    public var id: String
    public var botId: String
    public var targetThreadId: String
    public var title: String
    public var prompt: String
    public var scheduleKind: String
    public var scheduleExpr: String
    public var originalSchedule: String
    public var enabled: Bool
    public var missedPolicy: String
    public var notifyPolicy: String
    public var escalateToChief: Bool
    public var timeoutMs: Int
    public var source: String
    public var nextRunAt: String?
    public var lastRunAt: String?
    public var lastStatus: String
    public var lastError: String
    public var lastDurationMs: Int
    public var createdAt: String?
    public var updatedAt: String?

    public init(
        id: String,
        botId: String,
        targetThreadId: String = "",
        title: String,
        prompt: String,
        scheduleKind: String = "daily",
        scheduleExpr: String = "09:00",
        originalSchedule: String = "",
        enabled: Bool = true,
        missedPolicy: String = "skip",
        notifyPolicy: String = "always",
        escalateToChief: Bool = false,
        timeoutMs: Int = 600_000,
        source: String = "manual",
        nextRunAt: String? = nil,
        lastRunAt: String? = nil,
        lastStatus: String = "",
        lastError: String = "",
        lastDurationMs: Int = 0,
        createdAt: String? = nil,
        updatedAt: String? = nil
    ) {
        self.id = id
        self.botId = botId
        self.targetThreadId = targetThreadId.isEmpty ? botId : targetThreadId
        self.title = title
        self.prompt = prompt
        self.scheduleKind = scheduleKind
        self.scheduleExpr = scheduleExpr
        self.originalSchedule = originalSchedule
        self.enabled = enabled
        self.missedPolicy = missedPolicy
        self.notifyPolicy = notifyPolicy
        self.escalateToChief = escalateToChief
        self.timeoutMs = timeoutMs
        self.source = source
        self.nextRunAt = nextRunAt
        self.lastRunAt = lastRunAt
        self.lastStatus = lastStatus
        self.lastError = lastError
        self.lastDurationMs = lastDurationMs
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    enum CodingKeys: String, CodingKey {
        case id, botId, targetThreadId, title, prompt
        case scheduleKind, scheduleExpr, originalSchedule
        case enabled, missedPolicy, notifyPolicy, escalateToChief
        case timeoutMs, source, nextRunAt, lastRunAt, lastStatus, lastError, lastDurationMs
        case createdAt, updatedAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        botId = (try? c.decode(String.self, forKey: .botId)) ?? "chief"
        targetThreadId = (try? c.decode(String.self, forKey: .targetThreadId)) ?? botId
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        prompt = (try? c.decode(String.self, forKey: .prompt)) ?? ""
        scheduleKind = (try? c.decode(String.self, forKey: .scheduleKind)) ?? "daily"
        scheduleExpr = (try? c.decode(String.self, forKey: .scheduleExpr)) ?? "09:00"
        originalSchedule = (try? c.decode(String.self, forKey: .originalSchedule)) ?? ""
        enabled = (try? c.decode(Bool.self, forKey: .enabled)) ?? false
        missedPolicy = (try? c.decode(String.self, forKey: .missedPolicy)) ?? "skip"
        notifyPolicy = (try? c.decode(String.self, forKey: .notifyPolicy)) ?? "always"
        escalateToChief = (try? c.decode(Bool.self, forKey: .escalateToChief)) ?? false
        timeoutMs = (try? c.decode(Int.self, forKey: .timeoutMs)) ?? 600_000
        source = (try? c.decode(String.self, forKey: .source)) ?? "manual"
        nextRunAt = try? c.decodeIfPresent(String.self, forKey: .nextRunAt)
        lastRunAt = try? c.decodeIfPresent(String.self, forKey: .lastRunAt)
        lastStatus = (try? c.decode(String.self, forKey: .lastStatus)) ?? ""
        lastError = (try? c.decode(String.self, forKey: .lastError)) ?? ""
        lastDurationMs = (try? c.decode(Int.self, forKey: .lastDurationMs)) ?? 0
        createdAt = try? c.decodeIfPresent(String.self, forKey: .createdAt)
        updatedAt = try? c.decodeIfPresent(String.self, forKey: .updatedAt)
    }
}

public struct ScheduledJobRun: Codable, Sendable, Identifiable, Equatable, Hashable {
    public var id: String
    public var jobId: String
    public var botId: String
    public var targetThreadId: String
    public var triggerType: String
    public var slotKey: String
    public var status: String
    public var suppressedSilent: Bool
    public var outputPreview: String
    public var error: String
    public var durationMs: Int
    public var startedAt: String
    public var finishedAt: String?

    enum CodingKeys: String, CodingKey {
        case id, jobId, botId, targetThreadId, triggerType, slotKey
        case status, suppressedSilent, outputPreview, error, durationMs, startedAt, finishedAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        jobId = (try? c.decode(String.self, forKey: .jobId)) ?? ""
        botId = (try? c.decode(String.self, forKey: .botId)) ?? ""
        targetThreadId = (try? c.decode(String.self, forKey: .targetThreadId)) ?? botId
        triggerType = (try? c.decode(String.self, forKey: .triggerType)) ?? "schedule"
        slotKey = (try? c.decode(String.self, forKey: .slotKey)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? "running"
        suppressedSilent = (try? c.decode(Bool.self, forKey: .suppressedSilent)) ?? false
        outputPreview = (try? c.decode(String.self, forKey: .outputPreview)) ?? ""
        error = (try? c.decode(String.self, forKey: .error)) ?? ""
        durationMs = (try? c.decode(Int.self, forKey: .durationMs)) ?? 0
        startedAt = (try? c.decode(String.self, forKey: .startedAt)) ?? ""
        finishedAt = try? c.decodeIfPresent(String.self, forKey: .finishedAt)
    }
}

public struct ScheduledJobApproval: Codable, Sendable, Identifiable, Equatable, Hashable {
    public var id: String
    public var jobId: String
    public var runId: String
    public var botId: String
    public var targetThreadId: String
    public var summary: String
    public var status: String
    public var createdAt: String
    public var resolvedAt: String?

    enum CodingKeys: String, CodingKey {
        case id, jobId, runId, botId, targetThreadId, summary, status, createdAt, resolvedAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        jobId = (try? c.decode(String.self, forKey: .jobId)) ?? ""
        runId = (try? c.decode(String.self, forKey: .runId)) ?? ""
        botId = (try? c.decode(String.self, forKey: .botId)) ?? ""
        targetThreadId = (try? c.decode(String.self, forKey: .targetThreadId)) ?? botId
        summary = (try? c.decode(String.self, forKey: .summary)) ?? ""
        status = (try? c.decode(String.self, forKey: .status)) ?? "pending"
        createdAt = (try? c.decode(String.self, forKey: .createdAt)) ?? ""
        resolvedAt = try? c.decodeIfPresent(String.self, forKey: .resolvedAt)
    }
}

public struct ScheduledJobInput: Encodable, Sendable {
    public var botId: String?
    public var targetThreadId: String?
    public var title: String?
    public var prompt: String?
    public var scheduleKind: String?
    public var scheduleExpr: String?
    public var enabled: Bool?
    public var missedPolicy: String?
    public var notifyPolicy: String?
    public var escalateToChief: Bool?
    public var timeoutMs: Int?

    public init(
        botId: String? = nil,
        targetThreadId: String? = nil,
        title: String? = nil,
        prompt: String? = nil,
        scheduleKind: String? = nil,
        scheduleExpr: String? = nil,
        enabled: Bool? = nil,
        missedPolicy: String? = nil,
        notifyPolicy: String? = nil,
        escalateToChief: Bool? = nil,
        timeoutMs: Int? = nil
    ) {
        self.botId = botId
        self.targetThreadId = targetThreadId
        self.title = title
        self.prompt = prompt
        self.scheduleKind = scheduleKind
        self.scheduleExpr = scheduleExpr
        self.enabled = enabled
        self.missedPolicy = missedPolicy
        self.notifyPolicy = notifyPolicy
        self.escalateToChief = escalateToChief
        self.timeoutMs = timeoutMs
    }
}

public struct ScheduledJobsListResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var jobs: [ScheduledJob]
    public var pendingApprovals: [ScheduledJobApproval]?
}

public struct ScheduledJobMutationResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var job: ScheduledJob?
    public var deleted: Bool?
    public var id: String?
}

public struct ScheduledJobRunNowResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var run: ScheduledJobRun?
}

public struct ScheduledJobRunsResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var runs: [ScheduledJobRun]
}

public struct ScheduledJobApprovalResolveResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var approval: ScheduledJobApproval?
}

public struct ConvertRoutinesResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var created: [ScheduledJob]?
    public var jobs: [ScheduledJob]?
}

public struct GrokImportPromptResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var version: Int?
    public var lang: String
    public var prompt: String
    public var formatHint: String

    public init(ok: Bool? = true, version: Int? = 1, lang: String = "en", prompt: String = "", formatHint: String = "") {
        self.ok = ok
        self.version = version
        self.lang = lang
        self.prompt = prompt
        self.formatHint = formatHint
    }
}

public struct GrokImportConflict: Codable, Sendable, Equatable, Hashable {
    public var exists: Bool
    public var existingId: String?
    public var existingName: String?
    public var canOverwrite: Bool
    public var isChiefName: Bool
    public var suggestedName: String?

    public init(
        exists: Bool = false,
        existingId: String? = nil,
        existingName: String? = nil,
        canOverwrite: Bool = false,
        isChiefName: Bool = false,
        suggestedName: String? = nil
    ) {
        self.exists = exists
        self.existingId = existingId
        self.existingName = existingName
        self.canOverwrite = canOverwrite
        self.isChiefName = isChiefName
        self.suggestedName = suggestedName
    }

    enum CodingKeys: String, CodingKey {
        case exists, existingId, existingName, canOverwrite, isChiefName, suggestedName
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        exists = (try? c.decode(Bool.self, forKey: .exists)) ?? false
        existingId = try? c.decodeIfPresent(String.self, forKey: .existingId)
        existingName = try? c.decodeIfPresent(String.self, forKey: .existingName)
        canOverwrite = (try? c.decode(Bool.self, forKey: .canOverwrite)) ?? false
        isChiefName = (try? c.decode(Bool.self, forKey: .isChiefName)) ?? false
        suggestedName = try? c.decodeIfPresent(String.self, forKey: .suggestedName)
    }
}

public struct GrokImportItem: Codable, Sendable, Equatable, Hashable, Identifiable {
    public var id: String { tempId }
    public var tempId: String
    public var selected: Bool
    public var name: String
    public var role: String
    public var tone: String
    public var instructions: String
    public var memory: String
    public var skills: [String]
    public var keywords: String
    public var pausedRoutines: [PausedRoutineNote]
    public var engine: EngineKind
    public var model: String
    public var sandbox: Bool
    public var redactedCount: Int
    public var redactedLabels: [String]
    public var conflict: GrokImportConflict
    public var conflictAction: String
    public var overwriteId: String?

    public init(
        tempId: String,
        selected: Bool = true,
        name: String,
        role: String = "",
        tone: String = "",
        instructions: String = "",
        memory: String = "",
        skills: [String] = [],
        keywords: String = "",
        pausedRoutines: [PausedRoutineNote] = [],
        engine: EngineKind = .acp,
        model: String = "gemini-4-hydrogen-medium",
        sandbox: Bool = true,
        redactedCount: Int = 0,
        redactedLabels: [String] = [],
        conflict: GrokImportConflict = GrokImportConflict(),
        conflictAction: String = "create_copy",
        overwriteId: String? = nil
    ) {
        self.tempId = tempId
        self.selected = selected
        self.name = name
        self.role = role
        self.tone = tone
        self.instructions = instructions
        self.memory = memory
        self.skills = skills
        self.keywords = keywords
        self.pausedRoutines = pausedRoutines
        self.engine = engine
        self.model = model
        self.sandbox = sandbox
        self.redactedCount = redactedCount
        self.redactedLabels = redactedLabels
        self.conflict = conflict
        self.conflictAction = conflictAction
        self.overwriteId = overwriteId
    }

    enum CodingKeys: String, CodingKey {
        case tempId, selected, name, role, tone, instructions, memory, skills, keywords
        case pausedRoutines, engine, model, sandbox, redactedCount, redactedLabels
        case conflict, conflictAction, overwriteId
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        tempId = (try? c.decode(String.self, forKey: .tempId)) ?? UUID().uuidString
        selected = (try? c.decode(Bool.self, forKey: .selected)) ?? true
        name = (try? c.decode(String.self, forKey: .name)) ?? ""
        role = (try? c.decode(String.self, forKey: .role)) ?? ""
        tone = (try? c.decode(String.self, forKey: .tone)) ?? ""
        instructions = (try? c.decode(String.self, forKey: .instructions)) ?? ""
        memory = (try? c.decode(String.self, forKey: .memory)) ?? ""
        skills = (try? c.decode([String].self, forKey: .skills)) ?? []
        keywords = (try? c.decode(String.self, forKey: .keywords)) ?? ""
        pausedRoutines = (try? c.decode([PausedRoutineNote].self, forKey: .pausedRoutines)) ?? []
        let engRaw = ((try? c.decode(String.self, forKey: .engine)) ?? "acp").lowercased()
        engine = engRaw == "local" ? .local : .acp
        model = (try? c.decode(String.self, forKey: .model)) ?? "gemini-4-hydrogen-medium"
        sandbox = (try? c.decode(Bool.self, forKey: .sandbox)) ?? true
        redactedCount = (try? c.decode(Int.self, forKey: .redactedCount)) ?? 0
        redactedLabels = (try? c.decode([String].self, forKey: .redactedLabels)) ?? []
        conflict = (try? c.decode(GrokImportConflict.self, forKey: .conflict)) ?? GrokImportConflict()
        conflictAction = (try? c.decode(String.self, forKey: .conflictAction)) ?? "create_copy"
        overwriteId = try? c.decodeIfPresent(String.self, forKey: .overwriteId)
    }
}

public struct GrokImportPreviewResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var format: String
    public var warnings: [String]
    public var totalRedactions: Int
    public var totalPausedRoutines: Int
    public var items: [GrokImportItem]

    enum CodingKeys: String, CodingKey {
        case ok, format, warnings, totalRedactions, totalPausedRoutines, items
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        ok = try? c.decodeIfPresent(Bool.self, forKey: .ok)
        format = (try? c.decode(String.self, forKey: .format)) ?? "json"
        warnings = (try? c.decode([String].self, forKey: .warnings)) ?? []
        totalRedactions = (try? c.decode(Int.self, forKey: .totalRedactions)) ?? 0
        totalPausedRoutines = (try? c.decode(Int.self, forKey: .totalPausedRoutines)) ?? 0
        items = (try? c.decode([GrokImportItem].self, forKey: .items)) ?? []
    }
}

public struct GrokImportSkippedItem: Codable, Sendable, Equatable {
    public var tempId: String?
    public var name: String?
    public var reason: String?
}

public struct GrokImportCommitResponse: Codable, Sendable, Equatable {
    public var ok: Bool?
    public var created: [Entity]
    public var updated: [Entity]
    public var skipped: [GrokImportSkippedItem]
    public var totalRedactions: Int

    enum CodingKeys: String, CodingKey {
        case ok, created, updated, skipped, totalRedactions
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        ok = try? c.decodeIfPresent(Bool.self, forKey: .ok)
        created = (try? c.decode([Entity].self, forKey: .created)) ?? []
        updated = (try? c.decode([Entity].self, forKey: .updated)) ?? []
        skipped = (try? c.decode([GrokImportSkippedItem].self, forKey: .skipped)) ?? []
        totalRedactions = (try? c.decode(Int.self, forKey: .totalRedactions)) ?? 0
    }
}

public struct PairingCandidate: Codable, Sendable, Equatable, Identifiable, Hashable {
    public var id: String { "\(source):\(url)" }
    public var url: String
    public var source: String
    public var recommended: Bool?

    public init(url: String, source: String, recommended: Bool? = nil) {
        self.url = url
        self.source = source
        self.recommended = recommended
    }
}

public struct PairingInfoResponse: Codable, Sendable, Equatable {
    public var hostName: String
    public var recommendedUrl: String?
    public var tailscaleServeConfigured: Bool
    public var tailscaleDnsName: String?
    public var candidates: [PairingCandidate]
    public var authMode: String?
    public var protocolVersion: Int?
    public var version: String?

    public init(
        hostName: String = "",
        recommendedUrl: String? = nil,
        tailscaleServeConfigured: Bool = false,
        tailscaleDnsName: String? = nil,
        candidates: [PairingCandidate] = [],
        authMode: String? = nil,
        protocolVersion: Int? = nil,
        version: String? = nil
    ) {
        self.hostName = hostName
        self.recommendedUrl = recommendedUrl
        self.tailscaleServeConfigured = tailscaleServeConfigured
        self.tailscaleDnsName = tailscaleDnsName
        self.candidates = candidates
        self.authMode = authMode
        self.protocolVersion = protocolVersion
        self.version = version
    }

    enum CodingKeys: String, CodingKey {
        case hostName, recommendedUrl, tailscaleServeConfigured, tailscaleDnsName
        case candidates, authMode, protocolVersion, version
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        hostName = (try? c.decode(String.self, forKey: .hostName)) ?? ""
        recommendedUrl = try? c.decodeIfPresent(String.self, forKey: .recommendedUrl)
        tailscaleServeConfigured = (try? c.decode(Bool.self, forKey: .tailscaleServeConfigured)) ?? false
        tailscaleDnsName = try? c.decodeIfPresent(String.self, forKey: .tailscaleDnsName)
        candidates = (try? c.decode([PairingCandidate].self, forKey: .candidates)) ?? []
        authMode = try? c.decodeIfPresent(String.self, forKey: .authMode)
        protocolVersion = try? c.decodeIfPresent(Int.self, forKey: .protocolVersion)
        version = try? c.decodeIfPresent(String.self, forKey: .version)
    }
}

public struct PairingCodeResponse: Codable, Sendable, Equatable, Identifiable {
    public var ok: Bool
    public var id: String
    public var code: String
    public var uri: String
    public var qrSvg: String?
    public var url: String
    public var hostName: String
    public var expiresAt: String
    public var ttlSeconds: Int

    public init(
        ok: Bool = true,
        id: String,
        code: String,
        uri: String,
        qrSvg: String? = nil,
        url: String,
        hostName: String,
        expiresAt: String,
        ttlSeconds: Int
    ) {
        self.ok = ok
        self.id = id
        self.code = code
        self.uri = uri
        self.qrSvg = qrSvg
        self.url = url
        self.hostName = hostName
        self.expiresAt = expiresAt
        self.ttlSeconds = ttlSeconds
    }

    public var expiresAtDate: Date? {
        let withFrac = ISO8601DateFormatter()
        withFrac.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let parsed = withFrac.date(from: expiresAt) {
            return parsed
        }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: expiresAt)
    }
}

public struct AuthTokensListResponse: Codable, Sendable, Equatable {
    public var tokens: [PairedDevice]
}

public struct PairingServerMeta: Codable, Sendable, Equatable {
    public var version: String?
    public var protocolVersion: Int?
    public var serverInstanceId: String?
    public var capabilities: [String]?
}

public struct PairingExchangeResponse: Codable, Sendable, Equatable {
    public var ok: Bool
    public var token: String
    public var device: PairedDevice
    public var server: PairingServerMeta?
}

public struct UploadResponse: Codable, Sendable, Equatable {
    public var ok: Bool
    public var attachment: AttachmentItem
}

public struct SendMessageResponse: Codable, Sendable, Equatable {
    public var cleared: Bool?
    public var runId: String?
    public var status: String?
    public var mode: String?
    public var threadId: String?
    public var userMessage: ChatMessage?
    public var entity: Entity?
}

public struct BotMutationResponse: Codable, Sendable, Equatable {
    public var bot: Entity?
    public var entity: Entity?
    public var group: Entity?
    public var sessionReset: Bool?

    public var resolvedEntity: Entity? { entity ?? bot ?? group }
}

public struct AcpModelGroup: Sendable, Identifiable, Equatable {
    public let id: String
    public let label: String
    public let options: [AcpModelOption]
}

public struct AcpModelOption: Sendable, Identifiable, Equatable {
    public var id: String { value }
    public let value: String
    public let label: String
}

public enum AcpModelCatalog {
    public static let groups: [AcpModelGroup] = [
        AcpModelGroup(id: "neon", label: "Gemini 4 Neon", options: [
            .init(value: "gemini-4-neon-medium", label: "Gemini 4 Neon (Medium)"),
            .init(value: "gemini-4-neon-low", label: "Gemini 4 Neon (Low)"),
            .init(value: "gemini-4-neon-high", label: "Gemini 4 Neon (High)"),
            .init(value: "gemini-4-neon-xhigh", label: "Gemini 4 Neon (XHigh)"),
        ]),
        AcpModelGroup(id: "helium", label: "Gemini Helium", options: [
            .init(value: "gemini-helium-medium", label: "Gemini Helium (Medium)"),
            .init(value: "gemini-helium-low", label: "Gemini Helium (Low)"),
            .init(value: "gemini-helium-high", label: "Gemini Helium (High)"),
            .init(value: "gemini-helium-xhigh", label: "Gemini Helium (XHigh)"),
        ]),
        AcpModelGroup(id: "hydrogen", label: "Gemini 4 Hydrogen", options: [
            .init(value: "gemini-4-hydrogen-medium", label: "Gemini 4 Hydrogen (Medium)"),
            .init(value: "gemini-4-hydrogen-low", label: "Gemini 4 Hydrogen (Low)"),
            .init(value: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)"),
            .init(value: "gemini-4-hydrogen-xhigh", label: "Gemini 4 Hydrogen (XHigh)"),
        ]),
        AcpModelGroup(id: "carbon", label: "Gemini 4 Carbon", options: [
            .init(value: "gemini-4-carbon-medium", label: "Gemini 4 Carbon (Medium)"),
            .init(value: "gemini-4-carbon-low", label: "Gemini 4 Carbon (Low)"),
            .init(value: "gemini-4-carbon-high", label: "Gemini 4 Carbon (High)"),
        ]),
        AcpModelGroup(id: "orch", label: "Orchestrator", options: [
            .init(value: "gemini-pro-orchestrator-neon", label: "Orchestrator (Neon)"),
            .init(value: "gemini-pro-orchestrator", label: "Orchestrator (Carbon)"),
            .init(value: "gemini-pro-orchestrator-argon", label: "Orchestrator (Argon)"),
        ]),
        AcpModelGroup(id: "claude", label: "Claude (Official ACP)", options: [
            .init(value: "claude-sonnet-5-5-medium", label: "Claude Sonnet 5.5 (Medium)"),
            .init(value: "claude-sonnet-5-5-low", label: "Claude Sonnet 5.5 (Low)"),
            .init(value: "claude-sonnet-5-5-high", label: "Claude Sonnet 5.5 (High)"),
            .init(value: "claude-opus-5-5-medium", label: "Claude Opus 5.5 (Medium)"),
            .init(value: "claude-opus-5-5-low", label: "Claude Opus 5.5 (Low)"),
            .init(value: "claude-opus-5-5-high", label: "Claude Opus 5.5 (High)"),
        ]),
        AcpModelGroup(id: "aliases", label: "Tier Aliases", options: [
            .init(value: "pro", label: "Pro (Auto)"),
            .init(value: "flash", label: "Flash (Auto)"),
            .init(value: "flash_lite", label: "Flash Lite (Fast)"),
        ]),
    ]

    public static let knownModelIds: Set<String> = Set(groups.flatMap(\.options).map(\.value))

    public static func displayLabel(for modelId: String, discovered: [AcpModelInfo] = []) -> String {
        for group in groups {
            if let match = group.options.first(where: { $0.value == modelId }) {
                return match.label
            }
        }
        if let hit = discovered.first(where: { $0.modelId == modelId }), !hit.name.isEmpty {
            return hit.name
        }
        return modelId.isEmpty ? "Default" : modelId
    }
}
