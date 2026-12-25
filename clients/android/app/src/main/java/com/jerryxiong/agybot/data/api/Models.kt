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
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull

val AgyJson: Json = Json {
    ignoreUnknownKeys = true
    isLenient = true
    coerceInputValues = true
    encodeDefaults = true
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
    val cacheReadTokens: Int = 0,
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
    @Serializable(with = FlexibleBooleanSerializer::class)
    val isImage: Boolean = false,
)

@Serializable
data class ThinkingStep(
    val id: String = "",
    val kind: String = "tool",
    val title: String = "",
    val detail: String = "",
    val status: String = "done",
)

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
    val thinking: String = "",
    val steps: List<ThinkingStep> = emptyList(),
    val tasks: List<RoutingTaskItem> = emptyList(),
    val summary: String = "",
    val status: String? = null,
    val elapsedMs: Long? = null,
    val model: String? = null,
    val engine: String? = null,
    val finishReason: String? = null,
    val error: String? = null,
    val streaming: Boolean = false,
)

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
    val name: String = "",
    val kind: String = "",
)

@Serializable
data class PendingPermission(
    val id: String,
    val runId: String = "",
    val threadId: String = "",
    val botId: String = "",
    val botName: String = "",
    val toolName: String = "",
    val title: String = "",
    val detail: String = "",
    val options: List<PermissionOption> = emptyList(),
    val signature: String? = null,
    val alwaysAllowLabel: String? = null,
    val createdAt: String = "",
)

@Serializable
data class ActiveRunInfo(
    val runId: String,
    val threadId: String = "",
    val botId: String = "",
    val botName: String = "",
    val status: String = "running",
    val phase: String? = null,
    val stepCount: Int = 0,
    val toolName: String? = null,
    val elapsedMs: Long = 0,
)

@Serializable
data class AcpModelInfo(
    val modelId: String,
    val name: String = "",
) {
    val displayLabel: String get() = name.ifBlank { AcpModelCatalog.displayLabel(modelId) }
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
    val displayName: String get() = label?.takeIf { it.isNotBlank() } ?: modelId?.takeIf { it.isNotBlank() } ?: id
}

@Serializable
data class LocalToolDescriptor(
    val name: String = "",
    val category: String = "",
    val description: String = "",
    @Serializable(with = FlexibleBooleanSerializer::class)
    val readOnly: Boolean = true,
)

@Serializable
data class LocalToolsCatalog(
    val readOnlyTools: List<LocalToolDescriptor> = emptyList(),
    val writeTools: List<LocalToolDescriptor> = emptyList(),
    val webSearchAvailable: Boolean = false,
)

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
    val localToolsCatalog: LocalToolsCatalog? = null,
    val entities: List<Entity> = emptyList(),
    val messagesByThread: Map<String, List<ChatMessage>> = emptyMap(),
    val threadMeta: Map<String, ThreadPaginationMeta> = emptyMap(),
    val activeRuns: List<ActiveRunInfo> = emptyList(),
    val pendingPermissions: List<PendingPermission> = emptyList(),
)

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
    val runId: String? = null,
    val deduplicated: Boolean = false,
)

@Serializable
data class BotMutationResponse(
    val ok: Boolean = true,
    val bot: Entity? = null,
    val entity: Entity? = null,
) {
    val resolvedEntity: Entity? get() = entity ?: bot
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

object AcpModelCatalog {
    data class Option(val id: String, val label: String)

    val presets: List<Option> = listOf(
        Option("gemini-helium-medium", "Gemini Helium (Medium)"),
        Option("gemini-helium-high", "Gemini Helium (High)"),
        Option("gemini-helium-low", "Gemini Helium (Low)"),
        Option("gemini-helium-xhigh", "Gemini Helium (XHigh)"),
        Option("gemini-4-hydrogen-medium", "Gemini 4 Hydrogen (Medium)"),
        Option("gemini-4-hydrogen-high", "Gemini 4 Hydrogen (High)"),
        Option("gemini-4-neon-medium", "Gemini 4 Neon (Medium)"),
        Option("gemini-4-neon-high", "Gemini 4 Neon (High)"),
        Option("gemini-4-carbon-high", "Gemini 4 Carbon (High)"),
        Option("claude-sonnet-4-6-medium", "Claude Sonnet 4.6"),
        Option("claude-opus-4-6-thinking", "Claude Opus 4.6 (Thinking)"),
    )

    private val labelMap: Map<String, String> = presets.associate { it.id to it.label }

    fun displayLabel(modelId: String): String {
        val clean = modelId.trim()
        if (clean.isEmpty()) return "Default"
        labelMap[clean]?.let { return it }
        val stripped = if (clean.contains("::")) clean.substringAfter("::") else clean
        return stripped
    }
}
