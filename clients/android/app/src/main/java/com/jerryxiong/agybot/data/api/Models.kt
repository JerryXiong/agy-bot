package com.jerryxiong.agybot.data.api

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull

val AgyJson: Json = Json {
    ignoreUnknownKeys = true
    isLenient = true
    coerceInputValues = true
    encodeDefaults = true
}

private val PrettyJson: Json = Json {
    prettyPrint = true
}

object FlexibleBooleanSerializer : KSerializer<Boolean> {
    override val descriptor: SerialDescriptor =
        PrimitiveSerialDescriptor("FlexibleBoolean", PrimitiveKind.BOOLEAN)

    override fun serialize(encoder: Encoder, value: Boolean) {
        encoder.encodeBoolean(value)
    }

    override fun deserialize(decoder: Decoder): Boolean {
        if (decoder is JsonDecoder) {
            val el = decoder.decodeJsonElement()
            if (el is JsonPrimitive) {
                el.booleanOrNull?.let { return it }
                el.intOrNull?.let { return it != 0 }
                val raw = el.content.trim().lowercase()
                if (raw == "true" || raw == "1") return true
                if (raw == "false" || raw == "0" || raw.isEmpty()) return false
            }
            return false
        }
        return decoder.decodeBoolean()
    }
}

object FlexibleStringSerializer : KSerializer<String> {
    override val descriptor: SerialDescriptor =
        PrimitiveSerialDescriptor("FlexibleString", PrimitiveKind.STRING)

    override fun serialize(encoder: Encoder, value: String) {
        encoder.encodeString(value)
    }

    override fun deserialize(decoder: Decoder): String {
        if (decoder is JsonDecoder) {
            val el = decoder.decodeJsonElement()
            if (el is JsonNull) return ""
            if (el is JsonPrimitive) return el.content
            return el.toString()
        }
        return decoder.decodeString()
    }
}

@Serializable
data class PausedRoutineNote(
    val title: String = "",
    val schedule: String = "",
    val description: String = "",
    val status: String = "paused",
)

@Serializable
data class ContextUsageInfo(
    val used: Int = 0,
    val windowSize: Int = 0,
    val percent: Double = 0.0,
    val inputTokens: Int = 0,
    val cacheReadTokens: Int = 0,
    val outputTokens: Int = 0,
    val source: String = "",
    val estimated: Boolean = false,
)

@Serializable
data class Entity(
    val id: String,
    val kind: String = "bot",
    val name: String = "",
    val short: String = "BT",
    val role: String = "",
    val subtitle: String = "",
    val color: String = "#5EB5F7",
    val bg1: String = "#1E3A5F",
    val bg2: String = "#0F223A",
    val avatarUrl: String = "",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val pinned: Boolean = false,
    val unread: Int = 0,
    val lastTime: String = "",
    val lastPreview: String = "",
    val lastMessageAt: String = "",
    val engine: String = "acp",
    val model: String = "gemini-4-hydrogen-medium",
    val tone: String = "",
    val instructions: String = "",
    val memory: String = "",
    val pausedRoutines: List<PausedRoutineNote> = emptyList(),
    @Serializable(with = FlexibleBooleanSerializer::class)
    val sandbox: Boolean = true,
    val skills: List<String> = emptyList(),
    val keywords: String = "",
    val members: List<String> = emptyList(),
    val agyConversationId: String? = null,
    val clearedSeq: Int = 0,
    @Serializable(with = FlexibleBooleanSerializer::class)
    val custom: Boolean = false,
    val createdAt: String = "",
    val contextUsage: ContextUsageInfo? = null,
) {
    val isChief: Boolean get() = kind == "chief" || id == "chief"
    val isGroup: Boolean get() = kind == "group"
    val isLocalEngine: Boolean get() = engine.equals("local", ignoreCase = true)

    val sortRank: Int
        get() = when {
            isChief -> 0
            !isGroup -> 1
            else -> 2
        }

    val effectiveTimestamp: String
        get() = lastMessageAt.ifBlank { createdAt }

    companion object {
        fun sortRoster(list: List<Entity>): List<Entity> =
            list.sortedWith(
                compareByDescending<Entity> { it.pinned }
                    .thenBy { it.sortRank }
                    .thenByDescending { it.effectiveTimestamp }
                    .thenBy { it.createdAt }
            )
    }
}

@Serializable
data class AttachmentItem(
    val id: String = "",
    val name: String = "file",
    val mimeType: String = "application/octet-stream",
    val size: Long = 0,
    val path: String = "",
    val url: String = "",
    val kind: String = "file",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val isImage: Boolean = false,
) {
    val effectiveIsImage: Boolean
        get() = isImage || kind.equals("image", ignoreCase = true) || mimeType.startsWith("image/", ignoreCase = true)
}

@Serializable
data class ToolCallSummary(
    val toolCallId: String? = null,
    val name: String? = null,
    val title: String? = null,
    val summary: String? = null,
    val kind: String? = null,
    val status: String? = null,
) {
    val displayLabel: String
        get() = (summary ?: title ?: name ?: "tool").trim().ifEmpty { "tool" }

    val isRunning: Boolean
        get() = status?.lowercase() in setOf("running", "in_progress", "pending")

    val isError: Boolean
        get() = status?.lowercase() in setOf("error", "failed")
}

@Serializable
data class ReasoningStep(
    val stepIndex: Int? = null,
    val thinking: String? = null,
    val toolCalls: List<ToolCallSummary> = emptyList(),
    @Serializable(with = FlexibleBooleanSerializer::class)
    val hasContent: Boolean = false,
)

@Serializable
data class TokenUsageMeta(
    val inputTokens: Int? = null,
    val outputTokens: Int? = null,
    val cacheReadTokens: Int? = null,
    val totalTokens: Int? = null,
)

@Serializable
data class ReasoningMeta(
    val thinking: String? = null,
    val steps: List<ReasoningStep> = emptyList(),
    val toolCalls: List<ToolCallSummary> = emptyList(),
    val model: String? = null,
    val durationMs: Long? = null,
    val usage: TokenUsageMeta? = null,
    val finishReason: String? = null,
) {
    val allToolCalls: List<ToolCallSummary>
        get() = toolCalls.ifEmpty { steps.flatMap { it.toolCalls } }

    val hasVisibleDetails: Boolean
        get() = !thinking.isNullOrBlank() || steps.isNotEmpty() || allToolCalls.isNotEmpty()
}

/**
 * Supports both Sidecar `routing_trace` steps (`{ label, done, status, error }`)
 * and legacy flat thinking step items (`{ id, kind, title, detail, status }`).
 */
@Serializable
data class ThinkingStep(
    val id: String = "",
    val kind: String = "tool",
    val title: String = "",
    val detail: String = "",
    val label: String? = null,
    @Serializable(with = FlexibleBooleanSerializer::class)
    val done: Boolean = false,
    val status: String = "",
    val error: String? = null,
) {
    val effectiveLabel: String
        get() = label?.takeIf { it.isNotBlank() } ?: title.ifBlank { kind }

    val isDone: Boolean
        get() = done || status.equals("done", ignoreCase = true) || status.equals("completed", ignoreCase = true)

    val isError: Boolean
        get() = !error.isNullOrBlank() || status.equals("error", ignoreCase = true) || status.equals("failed", ignoreCase = true)
}

@Serializable
data class RoutingTaskItem(
    val botId: String = "",
    val botName: String = "",
    val brief: String = "",
    val status: String = "done",
    val preview: String = "",
    val error: String? = null,
)

@Serializable
data class MessageMeta(
    val attachments: List<AttachmentItem> = emptyList(),
    val reasoning: ReasoningMeta? = null,
    val thinking: String = "",
    val steps: List<ThinkingStep> = emptyList(),
    val tasks: List<RoutingTaskItem> = emptyList(),
    val summaryTitle: String? = null,
    val summary: String = "",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val open: Boolean = false,
    val createdBotId: String? = null,
    @Serializable(with = FlexibleBooleanSerializer::class)
    val partialProgress: Boolean = false,
    val status: String? = null,
    val elapsedMs: Long? = null,
    val model: String? = null,
    val engine: String? = null,
    val finishReason: String? = null,
    val error: String? = null,
    @Serializable(with = FlexibleBooleanSerializer::class)
    val streaming: Boolean = false,
) {
    val effectiveThinking: String
        get() = reasoning?.thinking?.takeIf { it.isNotBlank() } ?: thinking

    val effectiveToolCalls: List<ToolCallSummary>
        get() = reasoning?.allToolCalls.orEmpty()

    val effectiveDurationMs: Long?
        get() = reasoning?.durationMs ?: elapsedMs

    val hasReasoningDetails: Boolean
        get() {
            if (reasoning?.hasVisibleDetails == true) return true
            if (thinking.isNotBlank()) return true
            // Legacy flat thinking steps (distinct from routing_trace steps which use `label`)
            return summaryTitle.isNullOrBlank() &&
                tasks.isEmpty() &&
                steps.any { it.title.isNotBlank() || it.detail.isNotBlank() }
        }

    val effectiveRoutingSummary: String?
        get() = summaryTitle?.takeIf { it.isNotBlank() } ?: summary.takeIf { it.isNotBlank() }
}

@Serializable
data class ChatMessage(
    val id: String,
    val seq: Int = 0,
    val updatedSeq: Int = 0,
    val threadId: String = "",
    val role: String = "bot",
    val senderId: String? = null,
    val type: String = "text",
    val text: String = "",
    val meta: MessageMeta? = null,
    val time: String = "",
    val createdAt: String = "",
)

@Serializable
data class PermissionOption(
    val optionId: String = "",
    val id: String? = null,
    val name: String = "",
    val label: String? = null,
    val kind: String = "",
) {
    val resolvedOptionId: String get() = optionId.ifBlank { id.orEmpty().ifBlank { "allow_once" } }
    val resolvedName: String get() = name.ifBlank { label.orEmpty().ifBlank { resolvedOptionId } }

    val isDestructiveOrReject: Boolean
        get() {
            val combined = "$kind $resolvedOptionId".lowercase()
            return combined.contains("reject") || combined.contains("deny") || combined.contains("cancel")
        }

    val isAlwaysAllow: Boolean
        get() {
            if (isDestructiveOrReject) return false
            val combined = "$kind $resolvedOptionId".lowercase()
            return combined.contains("allow_always")
        }
}

@Serializable
data class PermissionGrantPreview(
    val signature: String = "",
    val displayLabel: String = "",
    val matchKind: String = "cmd",
)

@Serializable
data class PermissionToolCall(
    val title: String? = null,
    val name: String? = null,
    val kind: String? = null,
    val rawInput: JsonElement? = null,
) {
    val rawInputText: String?
        get() {
            val el = rawInput ?: return null
            if (el is JsonNull) return null
            if (el is JsonPrimitive) return el.content.takeIf { it.isNotBlank() }
            return runCatching { PrettyJson.encodeToString(JsonElement.serializer(), el) }
                .getOrElse { el.toString() }
                .takeIf { it.isNotBlank() }
        }
}

@Serializable
data class PendingPermission(
    val id: String,
    val runId: String = "",
    val threadId: String = "",
    val botId: String = "",
    val botName: String = "",
    val toolName: String = "",
    val title: String = "",
    val kind: String = "",
    val detail: String = "",
    val toolCall: PermissionToolCall? = null,
    val options: List<PermissionOption> = emptyList(),
    val grantPreview: PermissionGrantPreview? = null,
    val signature: String? = null,
    val alwaysAllowLabel: String? = null,
    @Serializable(with = FlexibleStringSerializer::class)
    val createdAt: String = "",
) {
    val displayTitle: String
        get() = listOfNotNull(toolCall?.title, toolCall?.name, title, toolName)
            .firstOrNull { it.isNotBlank() }
            ?.trim()
            ?: "Tool Permission"

    val displayToolKind: String
        get() = toolCall?.kind?.takeIf { it.isNotBlank() }
            ?: kind.takeIf { it.isNotBlank() }
            ?: toolName

    val displayDetail: String
        get() = detail.takeIf { it.isNotBlank() }
            ?: toolCall?.rawInputText
            ?: displayTitle

    val effectiveSignature: String?
        get() = grantPreview?.signature?.takeIf { it.isNotBlank() }
            ?: signature?.takeIf { it.isNotBlank() }

    val effectiveAlwaysAllowLabel: String?
        get() = grantPreview?.displayLabel?.takeIf { it.isNotBlank() }
            ?: alwaysAllowLabel?.takeIf { it.isNotBlank() }
}

@Serializable
data class ActiveRunInfo(
    val runId: String,
    val threadId: String = "",
    val botId: String = "",
    val botName: String = "",
    val userMessageId: String? = null,
    val promptPreview: String? = null,
    val status: String = "running",
    val label: String? = null,
    val toolCalls: List<ToolCallSummary> = emptyList(),
    val thinking: String = "",
    val steps: List<ReasoningStep> = emptyList(),
    val usage: TokenUsageMeta? = null,
    val partialText: String = "",
    val model: String? = null,
    val startedAt: Double? = null,
    val active: Boolean? = null,
    val phase: String? = null,
    val stepCount: Int = 0,
    @SerialName("toolName")
    private val rawToolName: String? = null,
    val elapsedMs: Long = 0,
) {
    val isQueued: Boolean
        get() = status.equals("queued", ignoreCase = true)

    val isTerminal: Boolean
        get() {
            val st = status.lowercase()
            val terminalStatus = st in setOf("done", "error", "cancelled", "completed", "failed")
            return active == false || terminalStatus
        }

    val toolName: String?
        get() = rawToolName?.takeIf { it.isNotBlank() }
            ?: label?.takeIf { it.isNotBlank() }
            ?: toolCalls.lastOrNull()?.displayLabel

    val effectiveStepCount: Int
        get() = maxOf(stepCount, steps.size, toolCalls.size)
}

@Serializable
data class AcpModelInfo(
    val modelId: String = "",
    val id: String? = null,
    val name: String = "",
    val label: String? = null,
) {
    val resolvedModelId: String get() = modelId.ifBlank { id.orEmpty() }
    val displayLabel: String
        get() = name.ifBlank { label.orEmpty() }.ifBlank { AcpModelCatalog.displayLabel(resolvedModelId) }
}

@Serializable
data class ModelProviderConfig(
    val id: String,
    val name: String = "",
    val preset: String = "custom",
    val baseUrl: String = "http://127.0.0.1:8000",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val hasApiKey: Boolean = false,
    val apiKeyMasked: String = "",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val enabled: Boolean = true,
    val manualModels: List<String> = emptyList(),
) {
    val displayName: String get() = name.ifBlank { id }
}

@Serializable
data class LocalModelItem(
    val id: String,
    val modelId: String? = null,
    val label: String? = null,
    val providerId: String? = null,
    val providerName: String? = null,
    val modelType: String? = null,
    val maxModelLen: Int? = null,
) {
    val rawModelId: String
        get() = modelId?.trim()?.takeIf { it.isNotEmpty() }
            ?: if (id.contains("::")) id.substringAfter("::") else id

    val displayName: String
        get() = label?.trim()?.takeIf { it.isNotEmpty() } ?: rawModelId
}

@Serializable
data class ModelProviderProbeResult(
    val providerId: String = "default",
    val providerName: String = "",
    val preset: String = "custom",
    val baseUrl: String = "",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val enabled: Boolean = true,
    @Serializable(with = FlexibleBooleanSerializer::class)
    val ok: Boolean = false,
    val models: List<LocalModelItem> = emptyList(),
    val error: String? = null,
)

@Serializable
data class LocalLlmPayload(
    @Serializable(with = FlexibleBooleanSerializer::class)
    val ok: Boolean = false,
    val baseUrl: String? = null,
    val preset: String? = null,
    val models: List<LocalModelItem> = emptyList(),
    val providers: List<ModelProviderProbeResult> = emptyList(),
    val error: String? = null,
)

@Serializable
data class ModelProvidersUpdatedPayload(
    val providers: List<ModelProviderConfig> = emptyList(),
    val localLlm: LocalLlmPayload? = null,
)

@Serializable
data class LocalSettingsUpdatedPayload(
    val preset: String = "omlx",
    val baseUrl: String = "http://127.0.0.1:8000",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val hasApiKey: Boolean = false,
    val apiKeyMasked: String = "",
    val localLlm: LocalLlmPayload? = null,
)

data class LocalModelGroup(
    val providerId: String,
    val providerName: String,
    val models: List<LocalModelItem>,
)

@Serializable
data class LocalToolDescriptor(
    val name: String = "",
    val kind: String = "",
    val category: String = "",
    val description: String = "",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val requiresApproval: Boolean = false,
    @Serializable(with = FlexibleBooleanSerializer::class)
    val readOnly: Boolean = true,
)

@Serializable
data class LocalToolsCatalog(
    val readOnly: List<LocalToolDescriptor> = emptyList(),
    val engineering: List<LocalToolDescriptor> = emptyList(),
    val unsupportedModelKeys: List<String> = emptyList(),
    val readOnlyTools: List<LocalToolDescriptor> = emptyList(),
    val writeTools: List<LocalToolDescriptor> = emptyList(),
    @Serializable(with = FlexibleBooleanSerializer::class)
    val webSearchAvailable: Boolean = false,
) {
    val effectiveReadOnlyTools: List<LocalToolDescriptor>
        get() = readOnly.ifEmpty { readOnlyTools }

    val effectiveWriteTools: List<LocalToolDescriptor>
        get() = engineering.ifEmpty { writeTools }
}

@Serializable
data class BotSessionInfo(
    val id: String,
    val botId: String = "",
    val title: String = "",
    val agyConversationId: String? = null,
    @Serializable(with = FlexibleBooleanSerializer::class)
    val isActive: Boolean = false,
    val messageCount: Int = 0,
    val contextUsed: Int = 0,
    val contextWindow: Int = 0,
    val createdAt: String = "",
    val updatedAt: String = "",
)

@Serializable
data class ThreadPaginationMeta(
    val totalCount: Int = 0,
    val hasMoreBefore: Boolean = false,
    val oldestCursor: String? = null,
    val newestCursor: String? = null,
    val latestSeq: Int = 0,
)

@Serializable
data class HealthResponse(
    val ok: Boolean = false,
    val version: String = "",
    val protocolVersion: Int = 1,
    val acpAvailable: Boolean = false,
    val capabilities: List<String> = emptyList(),
    val serverInstanceId: String? = null,
    val authMode: String? = null,
)

@Serializable
data class BootstrapResponse(
    val ok: Boolean = true,
    val version: String = "",
    val protocolVersion: Int = 1,
    val serverInstanceId: String? = null,
    val syncCursor: Int = 0,
    val acpAvailable: Boolean = false,
    val acpModels: List<AcpModelInfo> = emptyList(),
    val localAvailable: Boolean = false,
    val localModels: List<LocalModelItem> = emptyList(),
    val modelProviders: List<ModelProviderConfig> = emptyList(),
    val localLlm: LocalLlmPayload? = null,
    val localWebSearchAvailable: Boolean = false,
    val localToolsCatalog: LocalToolsCatalog? = null,
    val entities: List<Entity> = emptyList(),
    val messagesByThread: Map<String, List<ChatMessage>> = emptyMap(),
    val threadMeta: Map<String, ThreadPaginationMeta> = emptyMap(),
    val activeRuns: List<ActiveRunInfo> = emptyList(),
    val pendingPermissions: List<PendingPermission> = emptyList(),
    val scheduledJobs: List<ScheduledJob> = emptyList(),
    val scheduledJobApprovals: List<ScheduledJobApproval> = emptyList(),
) {
    val resolvedLocalModels: List<LocalModelItem>
        get() = localLlm?.models?.takeIf { it.isNotEmpty() } ?: localModels

    val resolvedLocalAvailable: Boolean
        get() = localLlm?.ok == true || localAvailable || resolvedLocalModels.isNotEmpty()
}

@Serializable
data class ClearedThreadInfo(
    val threadId: String,
    val clearedSeq: Int = 0,
)

@Serializable
data class SyncDeltaResponse(
    val syncCursor: Int = 0,
    val nextCursor: Int = 0,
    val hasMore: Boolean = false,
    val messages: List<ChatMessage> = emptyList(),
    val clearedThreads: List<ClearedThreadInfo> = emptyList(),
    val entities: List<Entity> = emptyList(),
    val activeRuns: List<ActiveRunInfo>? = null,
    val pendingPermissions: List<PendingPermission>? = null,
)

@Serializable
data class MessagesPageResponse(
    val messages: List<ChatMessage> = emptyList(),
    val hasMoreBefore: Boolean = false,
    val hasMoreAfter: Boolean = false,
    val oldestCursor: String? = null,
    val newestCursor: String? = null,
    val latestSeq: Int = 0,
)

@Serializable
data class PairedDeviceInfo(
    val id: String = "",
    val name: String = "",
    val platform: String = "android",
)

@Serializable
data class PairingExchangeResponse(
    val ok: Boolean = false,
    val token: String = "",
    val device: PairedDeviceInfo? = null,
    val hostName: String? = null,
)

@Serializable
data class UploadResponse(
    val ok: Boolean = false,
    val attachment: AttachmentItem? = null,
)

@Serializable
data class SendMessageResponse(
    val ok: Boolean = false,
    val message: ChatMessage? = null,
    val userMessage: ChatMessage? = null,
    val runId: String? = null,
    val deduplicated: Boolean = false,
) {
    val resolvedMessage: ChatMessage? get() = userMessage ?: message
}

@Serializable
data class BotMutationResponse(
    val ok: Boolean = true,
    val bot: Entity? = null,
    val entity: Entity? = null,
    val group: Entity? = null,
) {
    val resolvedEntity: Entity? get() = entity ?: bot ?: group
}

@Serializable
data class SessionsListResponse(
    val ok: Boolean = true,
    val botId: String = "",
    val sessions: List<BotSessionInfo> = emptyList(),
)

@Serializable
data class SessionMutationResponse(
    val ok: Boolean = true,
    val session: BotSessionInfo? = null,
    val entity: Entity? = null,
    val messages: List<ChatMessage>? = null,
    val reusedEmpty: Boolean = false,
)

@Serializable
data class ServerProfile(
    val id: String,
    val name: String,
    val baseUrl: String,
    val hostName: String = "",
    val deviceId: String = "",
    val deviceName: String = "",
    val createdAt: String = "",
) {
    val isLocalLoopback: Boolean
        get() {
            val lower = baseUrl.lowercase()
            return lower.startsWith("http://127.0.0.1") ||
                lower.startsWith("http://localhost") ||
                lower.startsWith("http://10.0.2.2")
        }
}

enum class AppAppearance(val key: String) {
    SYSTEM("system"),
    DARK("dark"),
    LIGHT("light");

    companion object {
        fun fromKey(raw: String?): AppAppearance =
            entries.firstOrNull { it.key == raw } ?: SYSTEM
    }
}

enum class AppLanguage(val key: String) {
    AUTO("auto"),
    EN("en"),
    ZH("zh");

    companion object {
        fun fromKey(raw: String?): AppLanguage =
            entries.firstOrNull { it.key == raw } ?: AUTO
    }
}

/**
 * 100% parity with Mac/Apple `AcpModelCatalog` (clients/apple/Sources/AgyBotCore/Models/RuntimeModels.swift)
 * and `AppStore.displayLabelForLocalModel` (clients/apple/Sources/AgyBotCore/State/AppStore.swift).
 */
object AcpModelCatalog {
    data class Option(val id: String, val label: String)
    data class Group(val id: String, val label: String, val options: List<Option>)

    val groups: List<Group> = listOf(
        Group(
            id = "neon",
            label = "Gemini 4 Neon",
            options = listOf(
                Option("gemini-4-neon-medium", "Gemini 4 Neon (Medium)"),
                Option("gemini-4-neon-low", "Gemini 4 Neon (Low)"),
                Option("gemini-4-neon-high", "Gemini 4 Neon (High)"),
                Option("gemini-4-neon-xhigh", "Gemini 4 Neon (XHigh)"),
            ),
        ),
        Group(
            id = "helium",
            label = "Gemini Helium",
            options = listOf(
                Option("gemini-helium-medium", "Gemini Helium (Medium)"),
                Option("gemini-helium-low", "Gemini Helium (Low)"),
                Option("gemini-helium-high", "Gemini Helium (High)"),
                Option("gemini-helium-xhigh", "Gemini Helium (XHigh)"),
            ),
        ),
        Group(
            id = "hydrogen",
            label = "Gemini 4 Hydrogen",
            options = listOf(
                Option("gemini-4-hydrogen-medium", "Gemini 4 Hydrogen (Medium)"),
                Option("gemini-4-hydrogen-low", "Gemini 4 Hydrogen (Low)"),
                Option("gemini-4-hydrogen-high", "Gemini 4 Hydrogen (High)"),
                Option("gemini-4-hydrogen-xhigh", "Gemini 4 Hydrogen (XHigh)"),
            ),
        ),
        Group(
            id = "carbon",
            label = "Gemini 4 Carbon",
            options = listOf(
                Option("gemini-4-carbon-medium", "Gemini 4 Carbon (Medium)"),
                Option("gemini-4-carbon-low", "Gemini 4 Carbon (Low)"),
                Option("gemini-4-carbon-high", "Gemini 4 Carbon (High)"),
            ),
        ),
        Group(
            id = "orch",
            label = "Orchestrator",
            options = listOf(
                Option("gemini-pro-orchestrator-neon", "Orchestrator (Neon)"),
                Option("gemini-pro-orchestrator", "Orchestrator (Carbon)"),
                Option("gemini-pro-orchestrator-argon", "Orchestrator (Argon)"),
            ),
        ),
        Group(
            id = "claude",
            label = "Claude (Official ACP)",
            options = listOf(
                Option("claude-sonnet-5-5-medium", "Claude Sonnet 5.5 (Medium)"),
                Option("claude-sonnet-5-5-low", "Claude Sonnet 5.5 (Low)"),
                Option("claude-sonnet-5-5-high", "Claude Sonnet 5.5 (High)"),
                Option("claude-opus-5-5-medium", "Claude Opus 5.5 (Medium)"),
                Option("claude-opus-5-5-low", "Claude Opus 5.5 (Low)"),
                Option("claude-opus-5-5-high", "Claude Opus 5.5 (High)"),
            ),
        ),
        Group(
            id = "aliases",
            label = "Tier Aliases",
            options = listOf(
                Option("pro", "Pro (Auto)"),
                Option("flash", "Flash (Auto)"),
                Option("flash_lite", "Flash Lite (Fast)"),
            ),
        ),
    )

    val presets: List<Option> = groups.flatMap { it.options }
    val knownModelIds: Set<String> = presets.mapTo(LinkedHashSet()) { it.id }
    private val labelMap: Map<String, String> = presets.associate { it.id to it.label }

    fun displayLabel(modelId: String, discovered: List<AcpModelInfo> = emptyList()): String {
        val clean = modelId.trim()
        if (clean.isEmpty()) return "Default"
        labelMap[clean]?.let { return it }
        discovered.firstOrNull { it.resolvedModelId == clean }
            ?.let { info ->
                val n = info.name.ifBlank { info.label.orEmpty() }.trim()
                if (n.isNotEmpty()) return n
            }
        return clean
    }

    fun formatLocalModelDisplay(
        storedModel: String,
        modelProviders: List<ModelProviderConfig> = emptyList(),
        localModels: List<LocalModelItem> = emptyList(),
        fallbackLabel: String = "Local",
    ): String {
        val trimmed = storedModel.trim()
        if (trimmed.isEmpty()) return fallbackLabel
        val sepIdx = trimmed.indexOf("::")
        if (sepIdx >= 0) {
            val pid = trimmed.substring(0, sepIdx)
            val rawModel = trimmed.substring(sepIdx + 2)
            val provName = modelProviders.firstOrNull { it.id == pid }?.name?.takeIf { it.isNotBlank() }
                ?: localModels.firstOrNull { it.providerId == pid }?.providerName?.takeIf { it.isNotBlank() }
            return if (!provName.isNullOrBlank()) "$provName · $rawModel" else rawModel
        }
        if (modelProviders.size > 1) {
            val matched = localModels.firstOrNull { it.id == trimmed }
            val pname = matched?.providerName?.takeIf { it.isNotBlank() }
            if (pname != null) {
                return "$pname · ${matched.displayName}"
            }
        }
        return trimmed
    }

    fun formatModelDisplay(
        entity: Entity,
        acpModels: List<AcpModelInfo> = emptyList(),
        localModels: List<LocalModelItem> = emptyList(),
        modelProviders: List<ModelProviderConfig> = emptyList(),
    ): String {
        return if (entity.isLocalEngine) {
            formatLocalModelDisplay(
                storedModel = entity.model,
                modelProviders = modelProviders,
                localModels = localModels,
            )
        } else {
            displayLabel(modelId = entity.model, discovered = acpModels)
        }
    }

    fun groupLocalModels(
        localModels: List<LocalModelItem>,
        modelProviders: List<ModelProviderConfig> = emptyList(),
        fallbackProviderName: String = "OpenAI-Compatible",
    ): List<LocalModelGroup> {
        val groups = mutableListOf<Pair<String, MutableList<LocalModelItem>>>()
        val namesById = LinkedHashMap<String, String>()
        val indexById = HashMap<String, Int>()
        for (item in localModels) {
            val pid = item.providerId?.takeIf { it.isNotBlank() } ?: "default"
            val pname = item.providerName?.takeIf { it.isNotBlank() }
                ?: modelProviders.firstOrNull { it.id == pid }?.name?.takeIf { it.isNotBlank() }
                ?: fallbackProviderName
            namesById.putIfAbsent(pid, pname)
            val existingIdx = indexById[pid]
            if (existingIdx != null) {
                groups[existingIdx].second.add(item)
            } else {
                indexById[pid] = groups.size
                groups.add(pid to mutableListOf(item))
            }
        }
        return groups.map { (pid, items) ->
            LocalModelGroup(
                providerId = pid,
                providerName = namesById[pid] ?: fallbackProviderName,
                models = items,
            )
        }
    }
}

/**
 * Reusable Mac-parity model formatter for ChatScreen top bar, QuickModelSheet, and GroupMembersSheet.
 */
fun formatModelDisplay(
    entity: Entity,
    acpModels: List<AcpModelInfo> = emptyList(),
    localModels: List<LocalModelItem> = emptyList(),
    modelProviders: List<ModelProviderConfig> = emptyList(),
): String = AcpModelCatalog.formatModelDisplay(
    entity = entity,
    acpModels = acpModels,
    localModels = localModels,
    modelProviders = modelProviders,
)

// === Scheduled Jobs (v0.5.0) ===

@Serializable
data class ScheduledJob(
    val id: String,
    val botId: String = "chief",
    val targetThreadId: String = "",
    val title: String = "",
    val prompt: String = "",
    val scheduleKind: String = "daily",
    val scheduleExpr: String = "09:00",
    val originalSchedule: String = "",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val enabled: Boolean = false,
    val missedPolicy: String = "skip",
    val notifyPolicy: String = "always",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val escalateToChief: Boolean = false,
    val timeoutMs: Int = 600_000,
    val source: String = "manual",
    val nextRunAt: String? = null,
    val lastRunAt: String? = null,
    val lastStatus: String = "",
    val lastError: String = "",
    val lastDurationMs: Int = 0,
)

@Serializable
data class ScheduledJobApproval(
    val id: String,
    val jobId: String = "",
    val runId: String = "",
    val botId: String = "",
    val targetThreadId: String = "",
    val summary: String = "",
    val status: String = "pending",
    val createdAt: String = "",
)

@Serializable
data class ScheduledJobsListResponse(
    val ok: Boolean = true,
    val jobs: List<ScheduledJob> = emptyList(),
    val pendingApprovals: List<ScheduledJobApproval> = emptyList(),
)

@Serializable
data class ScheduledJobMutationResponse(
    val ok: Boolean = true,
    val job: ScheduledJob? = null,
)

@Serializable
data class ScheduledJobRunNowResponse(
    val ok: Boolean = true,
)

@Serializable
data class JobsUpdatedSsePayload(
    val jobs: List<ScheduledJob> = emptyList(),
)

@Serializable
data class JobApprovalUpdatedSsePayload(
    val pendingApprovals: List<ScheduledJobApproval> = emptyList(),
)
