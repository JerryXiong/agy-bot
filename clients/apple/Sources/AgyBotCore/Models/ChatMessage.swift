import Foundation

public struct AttachmentItem: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var name: String
    public var path: String
    public var mimeType: String
    public var size: Int
    public var kind: String
    public var isText: Bool

    public init(
        id: String,
        name: String,
        path: String,
        mimeType: String = "application/octet-stream",
        size: Int = 0,
        kind: String = "file",
        isText: Bool = false
    ) {
        self.id = id
        self.name = name
        self.path = path
        self.mimeType = mimeType
        self.size = size
        self.kind = kind
        self.isText = isText
    }

    public var isImage: Bool {
        kind == "image" || mimeType.lowercased().hasPrefix("image/")
    }

    enum CodingKeys: String, CodingKey {
        case id, name, path, mimeType, size, kind, isText
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = (try? c.decode(String.self, forKey: .id)) ?? UUID().uuidString
        name = (try? c.decode(String.self, forKey: .name)) ?? "file"
        path = (try? c.decode(String.self, forKey: .path)) ?? ""
        mimeType = (try? c.decode(String.self, forKey: .mimeType)) ?? "application/octet-stream"
        size = (try? c.decode(Int.self, forKey: .size)) ?? 0
        kind = (try? c.decode(String.self, forKey: .kind)) ?? "file"
        isText = (try? c.decode(Bool.self, forKey: .isText)) ?? false
    }
}

public struct ToolCallSummary: Codable, Sendable, Equatable, Hashable {
    public var toolCallId: String?
    public var name: String?
    public var title: String?
    public var summary: String?
    public var kind: String?
    public var status: String?

    public init(
        toolCallId: String? = nil,
        name: String? = nil,
        title: String? = nil,
        summary: String? = nil,
        kind: String? = nil,
        status: String? = nil
    ) {
        self.toolCallId = toolCallId
        self.name = name
        self.title = title
        self.summary = summary
        self.kind = kind
        self.status = status
    }

    public var displayLabel: String {
        let s = (summary ?? title ?? name ?? "tool").trimmingCharacters(in: .whitespacesAndNewlines)
        return s.isEmpty ? "tool" : s
    }

    public var isRunning: Bool {
        let st = (status ?? "").lowercased()
        return st == "running" || st == "in_progress" || st == "pending"
    }

    public var isError: Bool {
        let st = (status ?? "").lowercased()
        return st == "error" || st == "failed"
    }
}

public struct ReasoningStep: Codable, Sendable, Equatable, Hashable {
    public var stepIndex: Int?
    public var thinking: String?
    public var toolCalls: [ToolCallSummary]?
    public var hasContent: Bool?

    public init(
        stepIndex: Int? = nil,
        thinking: String? = nil,
        toolCalls: [ToolCallSummary]? = nil,
        hasContent: Bool? = nil
    ) {
        self.stepIndex = stepIndex
        self.thinking = thinking
        self.toolCalls = toolCalls
        self.hasContent = hasContent
    }
}

public struct TokenUsageMeta: Codable, Sendable, Equatable, Hashable {
    public var inputTokens: Int?
    public var outputTokens: Int?
    public var cacheReadTokens: Int?
    public var totalTokens: Int?

    public init(
        inputTokens: Int? = nil,
        outputTokens: Int? = nil,
        cacheReadTokens: Int? = nil,
        totalTokens: Int? = nil
    ) {
        self.inputTokens = inputTokens
        self.outputTokens = outputTokens
        self.cacheReadTokens = cacheReadTokens
        self.totalTokens = totalTokens
    }
}

public struct ReasoningMeta: Codable, Sendable, Equatable, Hashable {
    public var thinking: String?
    public var steps: [ReasoningStep]?
    public var toolCalls: [ToolCallSummary]?
    public var model: String?
    public var durationMs: Int?
    public var usage: TokenUsageMeta?

    public init(
        thinking: String? = nil,
        steps: [ReasoningStep]? = nil,
        toolCalls: [ToolCallSummary]? = nil,
        model: String? = nil,
        durationMs: Int? = nil,
        usage: TokenUsageMeta? = nil
    ) {
        self.thinking = thinking
        self.steps = steps
        self.toolCalls = toolCalls
        self.model = model
        self.durationMs = durationMs
        self.usage = usage
    }

    public var allToolCalls: [ToolCallSummary] {
        if let direct = toolCalls, !direct.isEmpty { return direct }
        return (steps ?? []).flatMap { $0.toolCalls ?? [] }
    }

    public var hasVisibleDetails: Bool {
        let hasThought = !(thinking ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let hasSteps = !(steps ?? []).isEmpty
        return hasThought || hasSteps || !allToolCalls.isEmpty
    }
}

public struct RoutingTraceStep: Codable, Sendable, Equatable, Hashable {
    public var label: String?
    public var done: Bool?
    public var status: String?
    public var error: String?

    public init(label: String? = nil, done: Bool? = nil, status: String? = nil, error: String? = nil) {
        self.label = label
        self.done = done
        self.status = status
        self.error = error
    }

    public var isDone: Bool {
        done == true || status == "done" || status == "completed"
    }

    public var isError: Bool {
        if let error, !error.isEmpty { return true }
        return status == "error" || status == "failed"
    }
}

public struct MessageMeta: Codable, Sendable, Equatable, Hashable {
    public var streaming: Bool?
    public var attachments: [AttachmentItem]?
    public var reasoning: ReasoningMeta?
    public var summaryTitle: String?
    public var open: Bool?
    public var steps: [RoutingTraceStep]?
    public var createdBotId: String?
    public var partialProgress: Bool?

    public init(
        streaming: Bool? = nil,
        attachments: [AttachmentItem]? = nil,
        reasoning: ReasoningMeta? = nil,
        summaryTitle: String? = nil,
        open: Bool? = nil,
        steps: [RoutingTraceStep]? = nil,
        createdBotId: String? = nil,
        partialProgress: Bool? = nil
    ) {
        self.streaming = streaming
        self.attachments = attachments
        self.reasoning = reasoning
        self.summaryTitle = summaryTitle
        self.open = open
        self.steps = steps
        self.createdBotId = createdBotId
        self.partialProgress = partialProgress
    }
}

public struct ChatMessage: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var seq: Int
    public var updatedSeq: Int
    public var threadId: String
    public var role: String
    public var senderId: String?
    public var type: String
    public var text: String
    public var meta: MessageMeta?
    public var time: String
    public var createdAt: String

    public init(
        id: String,
        seq: Int = 0,
        updatedSeq: Int = 0,
        threadId: String,
        role: String,
        senderId: String? = nil,
        type: String = "text",
        text: String,
        meta: MessageMeta? = nil,
        time: String = "",
        createdAt: String = ""
    ) {
        self.id = id
        self.seq = seq
        self.updatedSeq = updatedSeq
        self.threadId = threadId
        self.role = role
        self.senderId = senderId
        self.type = type
        self.text = text
        self.meta = meta
        self.time = time
        self.createdAt = createdAt
    }

    enum CodingKeys: String, CodingKey {
        case id, seq, updatedSeq, threadId, role, senderId, type, text, meta, time, createdAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        seq = (try? c.decode(Int.self, forKey: .seq)) ?? 0
        updatedSeq = (try? c.decode(Int.self, forKey: .updatedSeq)) ?? seq
        threadId = (try? c.decode(String.self, forKey: .threadId)) ?? ""
        role = (try? c.decode(String.self, forKey: .role)) ?? "bot"
        senderId = try? c.decodeIfPresent(String.self, forKey: .senderId)
        type = (try? c.decode(String.self, forKey: .type)) ?? "text"
        text = (try? c.decode(String.self, forKey: .text)) ?? ""
        if let decodedMeta = try? c.decodeIfPresent(MessageMeta.self, forKey: .meta) {
            meta = decodedMeta
        } else if let metaString = try? c.decodeIfPresent(String.self, forKey: .meta),
                  let data = metaString.data(using: .utf8) {
            meta = try? JSONDecoder().decode(MessageMeta.self, from: data)
        } else {
            meta = nil
        }
        time = (try? c.decode(String.self, forKey: .time)) ?? ""
        createdAt = (try? c.decode(String.self, forKey: .createdAt)) ?? ""
    }

    public var isUser: Bool { role == "user" }
    public var isRoutingTrace: Bool { type == "routing_trace" }
    public var isStreaming: Bool { meta?.streaming == true }
    public var attachments: [AttachmentItem] { meta?.attachments ?? [] }
}
