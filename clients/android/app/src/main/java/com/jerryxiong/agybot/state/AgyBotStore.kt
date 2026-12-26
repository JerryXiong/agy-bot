package com.jerryxiong.agybot.state

import android.content.Context
import android.os.Build
import com.jerryxiong.agybot.data.api.AcpModelCatalog
import com.jerryxiong.agybot.data.api.AcpModelInfo
import com.jerryxiong.agybot.data.api.ActiveRunInfo
import com.jerryxiong.agybot.data.api.AgyBotApiClient
import com.jerryxiong.agybot.data.api.AgyJson
import com.jerryxiong.agybot.data.api.ApiException
import com.jerryxiong.agybot.data.api.AppAppearance
import com.jerryxiong.agybot.data.api.AppLanguage
import com.jerryxiong.agybot.data.api.AttachmentItem
import com.jerryxiong.agybot.data.api.BotSessionInfo
import com.jerryxiong.agybot.data.api.ChatMessage
import com.jerryxiong.agybot.data.api.Entity
import com.jerryxiong.agybot.data.api.JobApprovalUpdatedSsePayload
import com.jerryxiong.agybot.data.api.JobsUpdatedSsePayload
import com.jerryxiong.agybot.data.api.LocalModelGroup
import com.jerryxiong.agybot.data.api.LocalModelItem
import com.jerryxiong.agybot.data.api.LocalSettingsUpdatedPayload
import com.jerryxiong.agybot.data.api.LocalToolsCatalog
import com.jerryxiong.agybot.data.api.ModelProviderConfig
import com.jerryxiong.agybot.data.api.ModelProvidersUpdatedPayload
import com.jerryxiong.agybot.data.api.PairingUriParser
import com.jerryxiong.agybot.data.api.PendingPermission
import com.jerryxiong.agybot.data.api.ScheduledJob
import com.jerryxiong.agybot.data.api.ScheduledJobApproval
import com.jerryxiong.agybot.data.api.ServerProfile
import com.jerryxiong.agybot.data.api.SseClient
import com.jerryxiong.agybot.data.api.SseEvent
import com.jerryxiong.agybot.data.api.SseReadyPayload
import com.jerryxiong.agybot.data.api.ThreadPaginationMeta
import com.jerryxiong.agybot.data.db.AgyBotDatabase
import com.jerryxiong.agybot.data.db.LocalCacheRepository
import com.jerryxiong.agybot.data.security.KeystoreTokenStore
import com.jerryxiong.agybot.data.security.ServerProfileStore
import com.jerryxiong.agybot.service.ActiveRunForegroundService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import java.time.Instant
import java.util.UUID

enum class ConnectionStatus {
    OFFLINE, CONNECTING, LIVE, RECONNECTING, AUTH_REQUIRED
}

data class AgyBotUiState(
    val profiles: List<ServerProfile> = emptyList(),
    val activeServerId: String? = null,
    val connectionStatus: ConnectionStatus = ConnectionStatus.OFFLINE,
    val hostVersion: String = "",
    val entities: List<Entity> = emptyList(),
    val selectedThreadId: String = "chief",
    val messagesByThread: Map<String, List<ChatMessage>> = emptyMap(),
    val threadMeta: Map<String, ThreadPaginationMeta> = emptyMap(),
    val loadingOlderThreadId: String? = null,
    val activeRuns: List<ActiveRunInfo> = emptyList(),
    val pendingPermissions: List<PendingPermission> = emptyList(),
    val scheduledJobs: List<ScheduledJob> = emptyList(),
    val scheduledJobApprovals: List<ScheduledJobApproval> = emptyList(),
    val acpModels: List<AcpModelInfo> = emptyList(),
    val localModels: List<LocalModelItem> = emptyList(),
    val modelProviders: List<ModelProviderConfig> = emptyList(),
    val localToolsCatalog: LocalToolsCatalog? = null,
    val sessionsByBot: Map<String, List<BotSessionInfo>> = emptyMap(),
    val draftsByThread: Map<String, String> = emptyMap(),
    val pendingAttachments: List<AttachmentItem> = emptyList(),
    val isUploadingAttachment: Boolean = false,
    val isSending: Boolean = false,
    val appearance: AppAppearance = AppAppearance.SYSTEM,
    val language: AppLanguage = AppLanguage.AUTO,
    val backgroundGuardEnabled: Boolean = true,
    val toastMessage: String? = null,
    val pairingError: String? = null,
    val isPairing: Boolean = false,
    val incomingPairingUri: String? = null,
) {
    val activeProfile: ServerProfile?
        get() = profiles.firstOrNull { it.id == activeServerId } ?: profiles.firstOrNull()

    val selectedEntity: Entity?
        get() = entities.firstOrNull { it.id == selectedThreadId } ?: entities.firstOrNull()

    val currentMessages: List<ChatMessage>
        get() = messagesByThread[selectedThreadId].orEmpty()

    val currentActiveRuns: List<ActiveRunInfo>
        get() = activeRuns.filter { it.threadId == selectedThreadId && !it.isTerminal }

    val currentExecutingRuns: List<ActiveRunInfo>
        get() = activeRuns.filter { it.threadId == selectedThreadId && !it.isTerminal && !it.isQueued }

    val currentQueuedRuns: List<ActiveRunInfo>
        get() = activeRuns.filter { it.threadId == selectedThreadId && !it.isTerminal && it.isQueued }

    val currentPendingPermissions: List<PendingPermission>
        get() = pendingPermissions.filter { it.threadId == selectedThreadId }

    fun formatModelDisplay(entity: Entity): String =
        AcpModelCatalog.formatModelDisplay(
            entity = entity,
            acpModels = acpModels,
            localModels = localModels,
            modelProviders = modelProviders,
        )

    fun groupedLocalModels(fallbackProviderName: String = "OpenAI-Compatible"): List<LocalModelGroup> =
        AcpModelCatalog.groupLocalModels(
            localModels = localModels,
            modelProviders = modelProviders,
            fallbackProviderName = fallbackProviderName,
        )
}

@Serializable
private data class SseMessageEnvelope(
    val threadId: String = "",
    val message: ChatMessage? = null,
)

@Serializable
private data class SseEntityEnvelope(
    val entity: Entity? = null,
    val bot: Entity? = null,
)

@Serializable
private data class SseDeletedEnvelope(
    val id: String? = null,
    val botId: String? = null,
)

@Serializable
private data class SseClearedEnvelope(
    val threadId: String = "",
    val entity: Entity? = null,
)

@Serializable
private data class SsePermissionResolvedEnvelope(
    val id: String = "",
)

class AgyBotStore(private val appContext: Context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val profileStore = ServerProfileStore(appContext)
    private val tokenStore = KeystoreTokenStore(appContext)
    private val cacheRepo = LocalCacheRepository(AgyBotDatabase.getInstance(appContext).cacheDao())

    private val _state = MutableStateFlow(
        AgyBotUiState(
            profiles = profileStore.loadProfiles(),
            activeServerId = profileStore.activeServerId,
            appearance = profileStore.appearance,
            language = profileStore.language,
            backgroundGuardEnabled = profileStore.backgroundGuardEnabled,
        )
    )
    val state: StateFlow<AgyBotUiState> = _state.asStateFlow()

    @Volatile
    private var apiClient: AgyBotApiClient? = null
    private var sseClient: SseClient? = null
    private var syncCursor: Int = 0
    private var isAppInForeground: Boolean = true
    private var isGuardServiceRunning: Boolean = false

    // Mac-parity run_status coalescing: immediate on tool/status/label transitions, smooth 120ms for token deltas
    private val pendingRunUpdates = LinkedHashMap<String, ActiveRunInfo>()
    private val lastRunCommitAtMs = HashMap<String, Long>()
    private var runFlushJob: Job? = null

    init {
        val active = _state.value.activeProfile
        if (active != null) {
            connectProfile(active)
        }
    }

    fun currentApiClient(): AgyBotApiClient? = apiClient

    fun showToast(msg: String) {
        _state.update { it.copy(toastMessage = msg) }
    }

    fun clearToast() {
        _state.update { it.copy(toastMessage = null) }
    }

    fun handleIncomingPairingUri(rawUri: String) {
        _state.update { it.copy(incomingPairingUri = rawUri, pairingError = null) }
    }

    fun clearIncomingPairingUri() {
        _state.update { it.copy(incomingPairingUri = null) }
    }

    fun setAppearance(appearance: AppAppearance) {
        profileStore.appearance = appearance
        _state.update { it.copy(appearance = appearance) }
    }

    fun setLanguage(language: AppLanguage) {
        profileStore.language = language
        _state.update { it.copy(language = language) }
    }

    fun setBackgroundGuardEnabled(enabled: Boolean) {
        profileStore.backgroundGuardEnabled = enabled
        _state.update { it.copy(backgroundGuardEnabled = enabled) }
        if (!enabled) {
            stopBackgroundGuardIfNeeded()
        }
    }

    fun updateDraft(threadId: String, text: String) {
        _state.update { s ->
            val next = s.draftsByThread.toMutableMap()
            if (text.isEmpty()) next.remove(threadId) else next[threadId] = text
            s.copy(draftsByThread = next)
        }
    }

    fun removePendingAttachment(id: String) {
        _state.update { s ->
            s.copy(pendingAttachments = s.pendingAttachments.filterNot { it.id == id })
        }
    }

    fun selectThread(threadId: String) {
        _state.update { s ->
            val updatedEntities = s.entities.map { e ->
                if (e.id == threadId) e.copy(unread = 0) else e
            }
            s.copy(selectedThreadId = threadId, entities = updatedEntities)
        }
        scope.launch {
            runCatching { apiClient?.markRead(threadId) }
            val entity = _state.value.entities.firstOrNull { it.id == threadId }
            if (entity != null && !entity.isGroup) {
                refreshSessions(threadId)
            }
        }
    }

    fun pairAndConnect(
        rawUrl: String,
        rawCode: String,
        deviceName: String = defaultDeviceName(),
        hostLabel: String? = null,
        onSuccess: () -> Unit = {},
    ) {
        scope.launch {
            _state.update { it.copy(isPairing = true, pairingError = null) }
            try {
                val baseUrl = PairingUriParser.normalizeBaseUrl(rawUrl)
                val cleanCode = PairingUriParser.normalizeCode(rawCode)
                val cleanDevice = deviceName.trim().ifEmpty { defaultDeviceName() }
                val tempClient = AgyBotApiClient(baseUrl = baseUrl, token = null)

                val token: String
                val deviceId: String
                val resolvedHost: String
                if (cleanCode.isNotEmpty()) {
                    val exchanged = tempClient.exchangePairingCode(code = cleanCode, deviceName = cleanDevice)
                    if (!exchanged.ok || exchanged.token.isBlank()) {
                        throw ApiException.HttpError(400, "Pairing code exchange failed")
                    }
                    token = exchanged.token
                    deviceId = exchanged.device?.id.orEmpty()
                    resolvedHost = exchanged.hostName?.takeIf { it.isNotBlank() } ?: hostLabel ?: baseUrl
                } else {
                    // Direct loopback or token-optional host check
                    val health = tempClient.health()
                    if (!health.ok) throw ApiException.HttpError(503, "Host health check failed")
                    token = ""
                    deviceId = ""
                    resolvedHost = hostLabel ?: baseUrl
                }

                val existing = _state.value.profiles.firstOrNull { it.baseUrl.equals(baseUrl, ignoreCase = true) }
                val profileId = existing?.id ?: "srv_${UUID.randomUUID().toString().take(8)}"
                val profile = ServerProfile(
                    id = profileId,
                    name = resolvedHost,
                    baseUrl = baseUrl,
                    hostName = resolvedHost,
                    deviceId = deviceId,
                    deviceName = cleanDevice,
                    createdAt = Instant.now().toString(),
                )
                if (token.isNotBlank()) {
                    tokenStore.saveToken(profileId, token)
                } else {
                    tokenStore.deleteToken(profileId)
                }

                val updatedList = (_state.value.profiles.filterNot { it.id == profileId } + profile)
                profileStore.saveProfiles(updatedList)
                profileStore.activeServerId = profileId

                _state.update {
                    it.copy(
                        profiles = updatedList,
                        activeServerId = profileId,
                        isPairing = false,
                        pairingError = null,
                        incomingPairingUri = null,
                    )
                }
                connectProfile(profile)
                onSuccess()
            } catch (e: Exception) {
                _state.update {
                    it.copy(
                        isPairing = false,
                        pairingError = e.message ?: "Pairing failed",
                    )
                }
            }
        }
    }

    fun switchProfile(profileId: String) {
        val target = _state.value.profiles.firstOrNull { it.id == profileId } ?: return
        profileStore.activeServerId = profileId
        clearRunThrottleState()
        _state.update {
            it.copy(
                activeServerId = profileId,
                entities = emptyList(),
                messagesByThread = emptyMap(),
                activeRuns = emptyList(),
                pendingPermissions = emptyList(),
                acpModels = emptyList(),
                localModels = emptyList(),
                modelProviders = emptyList(),
            )
        }
        connectProfile(target)
    }

    fun removeProfile(profileId: String) {
        val remaining = _state.value.profiles.filterNot { it.id == profileId }
        tokenStore.deleteToken(profileId)
        profileStore.saveProfiles(remaining)
        scope.launch { cacheRepo.clearServer(profileId) }

        val nextActive = remaining.firstOrNull()
        profileStore.activeServerId = nextActive?.id
        clearRunThrottleState()
        _state.update {
            it.copy(
                profiles = remaining,
                activeServerId = nextActive?.id,
                entities = emptyList(),
                messagesByThread = emptyMap(),
                activeRuns = emptyList(),
                pendingPermissions = emptyList(),
                acpModels = emptyList(),
                localModels = emptyList(),
                modelProviders = emptyList(),
                connectionStatus = ConnectionStatus.OFFLINE,
            )
        }
        if (nextActive != null) {
            connectProfile(nextActive)
        } else {
            sseClient?.stop()
            sseClient = null
            apiClient = null
        }
    }

    fun reconnectNow() {
        val active = _state.value.activeProfile ?: return
        connectProfile(active)
    }

    fun onEnterForeground() {
        isAppInForeground = true
        stopBackgroundGuardIfNeeded()
        val active = _state.value.activeProfile ?: return
        if (sseClient == null || _state.value.connectionStatus != ConnectionStatus.LIVE) {
            connectProfile(active)
        } else {
            scope.launch {
                syncIncremental()
                refreshLocalModelsInternal()
            }
        }
    }

    fun onEnterBackground() {
        isAppInForeground = false
        val s = _state.value
        val hasActiveWork = s.activeRuns.any { !it.isTerminal } || s.pendingPermissions.isNotEmpty()
        if (hasActiveWork && s.backgroundGuardEnabled) {
            updateBackgroundGuardNotification()
        } else {
            // Idle background: disconnect SSE cleanly for zero battery drain
            sseClient?.stop()
            stopBackgroundGuardIfNeeded()
        }
    }

    private fun updateBackgroundGuardNotification() {
        if (isAppInForeground || !_state.value.backgroundGuardEnabled) {
            stopBackgroundGuardIfNeeded()
            return
        }
        val s = _state.value
        val pendingPerm = s.pendingPermissions.firstOrNull()
        val activeRun = s.activeRuns.firstOrNull { !it.isTerminal }
        when {
            pendingPerm != null -> {
                isGuardServiceRunning = true
                ActiveRunForegroundService.startOrUpdate(
                    appContext,
                    botName = pendingPerm.botName.ifBlank { "Agy Bot" },
                    isApproval = true,
                )
            }
            activeRun != null -> {
                isGuardServiceRunning = true
                ActiveRunForegroundService.startOrUpdate(
                    appContext,
                    botName = activeRun.botName.ifBlank { "Agy Bot" },
                    isApproval = false,
                )
            }
            else -> {
                // Work completed in background -> tear down foreground service & close SSE immediately
                stopBackgroundGuardIfNeeded()
                sseClient?.stop()
            }
        }
    }

    private fun stopBackgroundGuardIfNeeded() {
        if (isGuardServiceRunning) {
            isGuardServiceRunning = false
            ActiveRunForegroundService.stop(appContext)
        }
    }

    private fun clearRunThrottleState() {
        runFlushJob?.cancel()
        runFlushJob = null
        pendingRunUpdates.clear()
        lastRunCommitAtMs.clear()
    }

    private fun connectProfile(profile: ServerProfile) {
        sseClient?.stop()
        clearRunThrottleState()
        val token = tokenStore.readToken(profile.id)
        val client = AgyBotApiClient(baseUrl = profile.baseUrl, token = token)
        apiClient = client
        syncCursor = 0

        _state.update { it.copy(connectionStatus = ConnectionStatus.CONNECTING) }

        scope.launch {
            // 1. Instant local cache hydration so the screen renders immediately on launch
            val cachedEntities = cacheRepo.loadEntities(profile.id)
            val cachedMessages = cacheRepo.loadAllMessagesByThread(profile.id)
            if (cachedEntities.isNotEmpty()) {
                _state.update { s ->
                    val sorted = Entity.sortRoster(cachedEntities)
                    val targetThread = if (sorted.any { it.id == s.selectedThreadId }) s.selectedThreadId else sorted.first().id
                    s.copy(
                        entities = sorted,
                        selectedThreadId = targetThread,
                        messagesByThread = cachedMessages,
                    )
                }
            }

            // 2. Live bootstrap
            try {
                val boot = client.bootstrap(messagesLimit = 50)
                syncCursor = boot.syncCursor
                val sorted = Entity.sortRoster(boot.entities)
                val liveRuns = boot.activeRuns.filterNot { it.isTerminal }
                _state.update { s ->
                    val targetThread = if (sorted.any { it.id == s.selectedThreadId }) {
                        s.selectedThreadId
                    } else {
                        sorted.firstOrNull()?.id ?: "chief"
                    }
                    s.copy(
                        hostVersion = boot.version,
                        entities = sorted,
                        selectedThreadId = targetThread,
                        messagesByThread = boot.messagesByThread,
                        threadMeta = boot.threadMeta,
                        activeRuns = liveRuns,
                        pendingPermissions = boot.pendingPermissions,
                        scheduledJobs = boot.scheduledJobs,
                        scheduledJobApprovals = boot.scheduledJobApprovals,
                        acpModels = boot.acpModels,
                        localModels = boot.resolvedLocalModels,
                        modelProviders = boot.modelProviders,
                        localToolsCatalog = boot.localToolsCatalog,
                    )
                }
                cacheRepo.saveEntities(profile.id, sorted)
                for ((tid, msgs) in boot.messagesByThread) {
                    cacheRepo.saveMessages(profile.id, tid, msgs)
                }

                // 3. Start SSE stream
                val sse = SseClient(baseUrl = profile.baseUrl, token = token)
                sseClient = sse
                sse.start(
                    scope = scope,
                    onState = { sseState ->
                        val mapped = when (sseState) {
                            SseClient.State.CONNECTING -> ConnectionStatus.CONNECTING
                            SseClient.State.LIVE -> ConnectionStatus.LIVE
                            SseClient.State.RECONNECTING -> ConnectionStatus.RECONNECTING
                            SseClient.State.AUTH_REVOKED -> ConnectionStatus.AUTH_REQUIRED
                            SseClient.State.STOPPED -> ConnectionStatus.OFFLINE
                        }
                        _state.update { it.copy(connectionStatus = mapped) }
                    },
                    onEvent = { ev -> handleSseEvent(profile.id, ev) },
                    onReconnected = {
                        scope.launch {
                            syncIncremental()
                            refreshLocalModelsInternal()
                        }
                    },
                )
            } catch (e: ApiException.AuthRequired) {
                _state.update { it.copy(connectionStatus = ConnectionStatus.AUTH_REQUIRED) }
            } catch (e: ApiException.InvalidToken) {
                _state.update { it.copy(connectionStatus = ConnectionStatus.AUTH_REQUIRED) }
            } catch (e: Exception) {
                _state.update { it.copy(connectionStatus = ConnectionStatus.OFFLINE) }
                showToast(e.message ?: "Connection failed")
            }
        }
    }

    private suspend fun syncIncremental() {
        val client = apiClient ?: return
        val serverId = _state.value.activeServerId ?: return
        runCatching {
            val delta = client.syncDelta(since = syncCursor)
            syncCursor = maxOf(syncCursor, delta.nextCursor)
            _state.update { s ->
                val map = s.messagesByThread.toMutableMap()
                for (cleared in delta.clearedThreads) {
                    map[cleared.threadId] = emptyList()
                }
                for (msg in delta.messages) {
                    val list = map[msg.threadId].orEmpty().toMutableList()
                    val idx = list.indexOfFirst { it.id == msg.id }
                    if (idx >= 0) list[idx] = msg else list.add(msg)
                    list.sortBy { it.seq }
                    map[msg.threadId] = list
                }
                val nextEntities = if (delta.entities.isNotEmpty()) Entity.sortRoster(delta.entities) else s.entities
                val nextRuns = delta.activeRuns?.filterNot { it.isTerminal } ?: s.activeRuns
                val nextPerms = delta.pendingPermissions ?: s.pendingPermissions
                s.copy(
                    entities = nextEntities,
                    messagesByThread = map,
                    activeRuns = nextRuns,
                    pendingPermissions = nextPerms,
                )
            }
            if (delta.entities.isNotEmpty()) {
                cacheRepo.saveEntities(serverId, delta.entities)
            }
            delta.messages.groupBy { it.threadId }.forEach { (tid, msgs) ->
                cacheRepo.saveMessages(serverId, tid, msgs)
            }
        }
    }

    fun refreshLocalModels() {
        scope.launch { refreshLocalModelsInternal() }
    }

    private suspend fun refreshLocalModelsInternal() {
        val client = apiClient ?: return
        runCatching {
            val llm = client.fetchLocalModels()
            _state.update { s -> s.copy(localModels = llm.models) }
        }
    }

    private fun applyIncomingRunStatus(run: ActiveRunInfo) {
        if (run.isTerminal) {
            pendingRunUpdates.remove(run.runId)
            lastRunCommitAtMs.remove(run.runId)
            _state.update { s -> s.copy(activeRuns = mergeActiveRunStatus(s.activeRuns, run)) }
            updateBackgroundGuardNotification()
            return
        }

        val existing = _state.value.activeRuns.firstOrNull { it.runId == run.runId }
        if (existing == run) return

        val nowMs = System.currentTimeMillis()
        val lastCommit = lastRunCommitAtMs[run.runId] ?: 0L
        val significant = isSignificantRunTransition(existing, run)
        if (significant || (nowMs - lastCommit) >= RUN_STATUS_THROTTLE_MS) {
            pendingRunUpdates.remove(run.runId)
            lastRunCommitAtMs[run.runId] = nowMs
            _state.update { s -> s.copy(activeRuns = mergeActiveRunStatus(s.activeRuns, run)) }
            updateBackgroundGuardNotification()
        } else {
            pendingRunUpdates[run.runId] = run
            scheduleRunStatusFlush()
        }
    }

    private fun scheduleRunStatusFlush() {
        if (runFlushJob != null) return
        runFlushJob = scope.launch {
            delay(RUN_STATUS_THROTTLE_MS)
            runFlushJob = null
            if (pendingRunUpdates.isEmpty()) return@launch
            val batch = pendingRunUpdates.values.toList()
            pendingRunUpdates.clear()
            val nowMs = System.currentTimeMillis()
            _state.update { s ->
                var runs = s.activeRuns
                for (buffered in batch) {
                    lastRunCommitAtMs[buffered.runId] = nowMs
                    runs = mergeActiveRunStatus(runs, buffered)
                }
                s.copy(activeRuns = runs)
            }
            updateBackgroundGuardNotification()
        }
    }

    private fun handleSseEvent(serverId: String, ev: SseEvent) {
        if (ev.data.isBlank() || ev.event == "ping" || ev.event == "connected") return
        scope.launch {
            when (ev.event) {
                "ready" -> {
                    val ready = runCatching { AgyJson.decodeFromString<SseReadyPayload>(ev.data) }.getOrNull()
                    if (ready?.syncRequired == true) {
                        syncIncremental()
                    }
                }

                "message_added", "message_updated" -> {
                    val env = runCatching { AgyJson.decodeFromString<SseMessageEnvelope>(ev.data) }.getOrNull() ?: return@launch
                    val msg = env.message ?: return@launch
                    val tid = env.threadId.ifBlank { msg.threadId }
                    if (msg.updatedSeq > syncCursor) syncCursor = msg.updatedSeq
                    _state.update { s ->
                        val map = s.messagesByThread.toMutableMap()
                        val list = map[tid].orEmpty().toMutableList()
                        val idx = list.indexOfFirst { it.id == msg.id }
                        if (idx >= 0) list[idx] = msg else list.add(msg)
                        list.sortBy { it.seq }
                        map[tid] = list
                        s.copy(messagesByThread = map)
                    }
                    cacheRepo.saveMessages(serverId, tid, listOf(msg))
                }

                "entity_updated", "bot_created" -> {
                    val env = runCatching { AgyJson.decodeFromString<SseEntityEnvelope>(ev.data) }.getOrNull() ?: return@launch
                    val entity = env.entity ?: env.bot ?: return@launch
                    _state.update { s ->
                        val next = Entity.sortRoster(s.entities.filterNot { it.id == entity.id } + entity)
                        s.copy(entities = next)
                    }
                    cacheRepo.saveEntity(serverId, entity)
                }

                "bot_deleted" -> {
                    val env = runCatching { AgyJson.decodeFromString<SseDeletedEnvelope>(ev.data) }.getOrNull() ?: return@launch
                    val deletedId = env.id ?: env.botId ?: return@launch
                    _state.update { s ->
                        val remaining = s.entities.filterNot { it.id == deletedId }
                        val nextSelected = if (s.selectedThreadId == deletedId) {
                            remaining.firstOrNull()?.id ?: "chief"
                        } else {
                            s.selectedThreadId
                        }
                        s.copy(entities = remaining, selectedThreadId = nextSelected)
                    }
                    cacheRepo.deleteEntity(serverId, deletedId)
                }

                "thread_cleared" -> {
                    val env = runCatching { AgyJson.decodeFromString<SseClearedEnvelope>(ev.data) }.getOrNull() ?: return@launch
                    val tid = env.threadId
                    _state.update { s ->
                        val map = s.messagesByThread.toMutableMap()
                        map[tid] = emptyList()
                        val entities = if (env.entity != null) {
                            Entity.sortRoster(s.entities.filterNot { it.id == env.entity.id } + env.entity)
                        } else {
                            s.entities
                        }
                        s.copy(entities = entities, messagesByThread = map)
                    }
                    cacheRepo.clearThread(serverId, tid)
                }

                "run_status" -> {
                    val run = runCatching { AgyJson.decodeFromString<ActiveRunInfo>(ev.data) }.getOrNull() ?: return@launch
                    applyIncomingRunStatus(run)
                }

                "permission_request" -> {
                    val perm = runCatching { AgyJson.decodeFromString<PendingPermission>(ev.data) }.getOrNull() ?: return@launch
                    _state.update { s ->
                        val others = s.pendingPermissions.filterNot { it.id == perm.id }
                        s.copy(pendingPermissions = others + perm)
                    }
                    updateBackgroundGuardNotification()
                }

                "permission_resolved" -> {
                    val env = runCatching { AgyJson.decodeFromString<SsePermissionResolvedEnvelope>(ev.data) }.getOrNull() ?: return@launch
                    _state.update { s ->
                        s.copy(pendingPermissions = s.pendingPermissions.filterNot { it.id == env.id })
                    }
                    updateBackgroundGuardNotification()
                }

                "model_providers_updated" -> {
                    val payload = runCatching {
                        AgyJson.decodeFromString<ModelProvidersUpdatedPayload>(ev.data)
                    }.getOrNull() ?: return@launch
                    _state.update { s ->
                        s.copy(
                            modelProviders = payload.providers,
                            localModels = payload.localLlm?.models ?: s.localModels,
                        )
                    }
                }

                "local_settings_updated" -> {
                    val payload = runCatching {
                        AgyJson.decodeFromString<LocalSettingsUpdatedPayload>(ev.data)
                    }.getOrNull() ?: return@launch
                    val models = payload.localLlm?.models ?: return@launch
                    _state.update { s -> s.copy(localModels = models) }
                }

                "jobs_updated" -> {
                    val payload = runCatching {
                        AgyJson.decodeFromString<JobsUpdatedSsePayload>(ev.data)
                    }.getOrNull() ?: return@launch
                    _state.update { s -> s.copy(scheduledJobs = payload.jobs) }
                }

                "job_approval_updated" -> {
                    val payload = runCatching {
                        AgyJson.decodeFromString<JobApprovalUpdatedSsePayload>(ev.data)
                    }.getOrNull() ?: return@launch
                    _state.update { s -> s.copy(scheduledJobApprovals = payload.pendingApprovals) }
                }
            }
        }
    }

    fun refreshScheduledJobs() {
        val client = apiClient ?: return
        scope.launch {
            runCatching {
                val res = client.listScheduledJobs()
                _state.update { s ->
                    s.copy(
                        scheduledJobs = res.jobs,
                        scheduledJobApprovals = res.pendingApprovals,
                    )
                }
            }
        }
    }

    fun toggleScheduledJob(jobId: String, enabled: Boolean) {
        val client = apiClient ?: return
        scope.launch {
            runCatching {
                val res = client.toggleScheduledJob(jobId, enabled)
                res.job?.let { updated ->
                    _state.update { s ->
                        s.copy(scheduledJobs = s.scheduledJobs.map { if (it.id == updated.id) updated else it })
                    }
                }
            }.onFailure { err ->
                showToast(err.message ?: "Failed to update job")
            }
        }
    }

    fun runScheduledJobNow(jobId: String) {
        val client = apiClient ?: return
        scope.launch {
            runCatching {
                client.runScheduledJobNow(jobId)
                showToast("Triggered")
                refreshScheduledJobs()
            }.onFailure { err ->
                showToast(err.message ?: "Failed to run job")
            }
        }
    }

    fun resolveScheduledJobApproval(approvalId: String, approve: Boolean) {
        val client = apiClient ?: return
        scope.launch {
            runCatching {
                client.resolveScheduledJobApproval(approvalId, if (approve) "approve" else "reject")
                _state.update { s ->
                    s.copy(scheduledJobApprovals = s.scheduledJobApprovals.filterNot { it.id == approvalId })
                }
                refreshScheduledJobs()
            }.onFailure { err ->
                showToast(err.message ?: "Failed to resolve approval")
            }
        }
    }

    fun sendMessage(text: String, mode: String = "queue") {
        val client = apiClient ?: return
        val threadId = _state.value.selectedThreadId
        val attachments = _state.value.pendingAttachments
        val cleanText = text.trim()
        if (cleanText.isEmpty() && attachments.isEmpty()) return

        _state.update { s ->
            val nextDrafts = s.draftsByThread.toMutableMap().apply { remove(threadId) }
            s.copy(isSending = true, draftsByThread = nextDrafts, pendingAttachments = emptyList())
        }

        scope.launch {
            try {
                val res = client.sendMessage(
                    threadId = threadId,
                    text = cleanText,
                    attachments = attachments,
                    clientMsgId = "and_${UUID.randomUUID()}",
                    mode = mode,
                )
                res.resolvedMessage?.let { msg ->
                    _state.update { s ->
                        val map = s.messagesByThread.toMutableMap()
                        val list = map[threadId].orEmpty().toMutableList()
                        if (list.none { it.id == msg.id }) {
                            list.add(msg)
                            list.sortBy { it.seq }
                            map[threadId] = list
                        }
                        s.copy(messagesByThread = map)
                    }
                }
            } catch (e: Exception) {
                // Restore draft & attachments on failure
                _state.update { s ->
                    val nextDrafts = s.draftsByThread.toMutableMap().apply { put(threadId, cleanText) }
                    s.copy(draftsByThread = nextDrafts, pendingAttachments = attachments)
                }
                showToast(e.message ?: "Send failed")
            } finally {
                _state.update { it.copy(isSending = false) }
            }
        }
    }

    fun uploadAttachment(bytes: ByteArray, filename: String, mimeType: String) {
        val client = apiClient ?: return
        if (bytes.size > 8 * 1024 * 1024) {
            showToast("Attachment exceeds 8MB limit")
            return
        }
        scope.launch {
            _state.update { it.copy(isUploadingAttachment = true) }
            try {
                val res = client.uploadBinary(bytes, filename, mimeType)
                res.attachment?.let { att ->
                    _state.update { s ->
                        s.copy(pendingAttachments = (s.pendingAttachments + att).take(5))
                    }
                }
            } catch (e: Exception) {
                showToast(e.message ?: "Upload failed")
            } finally {
                _state.update { it.copy(isUploadingAttachment = false) }
            }
        }
    }

    fun loadOlderMessages(threadId: String) {
        val client = apiClient ?: return
        val meta = _state.value.threadMeta[threadId]
        val oldest = meta?.oldestCursor ?: _state.value.messagesByThread[threadId]?.firstOrNull()?.seq?.toString() ?: return
        if (_state.value.loadingOlderThreadId == threadId) return

        scope.launch {
            _state.update { it.copy(loadingOlderThreadId = threadId) }
            try {
                val page = client.fetchMessagesPage(threadId = threadId, before = oldest, limit = 50)
                _state.update { s ->
                    val map = s.messagesByThread.toMutableMap()
                    val existing = map[threadId].orEmpty()
                    val existingIds = existing.mapTo(HashSet()) { it.id }
                    val merged = (page.messages.filterNot { it.id in existingIds } + existing).sortedBy { it.seq }
                    map[threadId] = merged

                    val nextMeta = s.threadMeta.toMutableMap()
                    val prev = nextMeta[threadId]
                    nextMeta[threadId] = ThreadPaginationMeta(
                        totalCount = prev?.totalCount ?: merged.size,
                        hasMoreBefore = page.hasMoreBefore,
                        oldestCursor = page.oldestCursor ?: merged.firstOrNull()?.seq?.toString(),
                        newestCursor = prev?.newestCursor ?: merged.lastOrNull()?.seq?.toString(),
                        latestSeq = maxOf(prev?.latestSeq ?: 0, page.latestSeq),
                    )
                    s.copy(messagesByThread = map, threadMeta = nextMeta)
                }
            } catch (e: Exception) {
                showToast(e.message ?: "Failed to load history")
            } finally {
                _state.update { it.copy(loadingOlderThreadId = null) }
            }
        }
    }

    fun resolvePermission(permissionId: String, optionId: String?, remember: Boolean = false, cancelled: Boolean = false) {
        val client = apiClient ?: return
        scope.launch {
            try {
                client.resolvePermission(permissionId, optionId, remember, cancelled)
                _state.update { s ->
                    s.copy(pendingPermissions = s.pendingPermissions.filterNot { it.id == permissionId })
                }
                updateBackgroundGuardNotification()
            } catch (e: Exception) {
                showToast(e.message ?: "Failed to respond to permission")
            }
        }
    }

    fun cancelActiveRun(runId: String) {
        val client = apiClient ?: return
        scope.launch {
            runCatching { client.cancelRun(runId) }
        }
    }

    fun promoteQueuedRun(runId: String) {
        val client = apiClient ?: return
        scope.launch {
            runCatching { client.promoteRun(runId) }
        }
    }

    fun switchModel(botId: String, engine: String, model: String) {
        val client = apiClient ?: return
        val serverId = _state.value.activeServerId
        scope.launch {
            try {
                val res = client.switchModel(botId, engine, model)
                res.resolvedEntity?.let { updated ->
                    _state.update { s ->
                        s.copy(entities = Entity.sortRoster(s.entities.filterNot { it.id == updated.id } + updated))
                    }
                    if (serverId != null) cacheRepo.saveEntity(serverId, updated)
                }
            } catch (e: Exception) {
                showToast(e.message ?: "Model switch failed")
            }
        }
    }

    fun refreshSessions(botId: String) {
        val client = apiClient ?: return
        scope.launch {
            runCatching {
                val res = client.listSessions(botId)
                _state.update { s ->
                    val map = s.sessionsByBot.toMutableMap()
                    map[botId] = res.sessions
                    s.copy(sessionsByBot = map)
                }
            }
        }
    }

    fun createNewSession(botId: String) {
        val client = apiClient ?: return
        scope.launch {
            try {
                val res = client.createNewSession(botId)
                _state.update { s ->
                    val map = s.messagesByThread.toMutableMap()
                    map[botId] = emptyList()
                    val entities = if (res.entity != null) {
                        Entity.sortRoster(s.entities.filterNot { it.id == res.entity.id } + res.entity)
                    } else {
                        s.entities
                    }
                    s.copy(entities = entities, messagesByThread = map)
                }
                refreshSessions(botId)
            } catch (e: Exception) {
                showToast(e.message ?: "Failed to create session")
            }
        }
    }

    fun activateSession(botId: String, sessionId: String) {
        val client = apiClient ?: return
        scope.launch {
            try {
                val res = client.activateSession(botId, sessionId)
                _state.update { s ->
                    val map = s.messagesByThread.toMutableMap()
                    if (res.messages != null) map[botId] = res.messages
                    val entities = if (res.entity != null) {
                        Entity.sortRoster(s.entities.filterNot { it.id == res.entity.id } + res.entity)
                    } else {
                        s.entities
                    }
                    s.copy(entities = entities, messagesByThread = map)
                }
                refreshSessions(botId)
            } catch (e: Exception) {
                showToast(e.message ?: "Failed to switch session")
            }
        }
    }

    fun deleteSession(botId: String, sessionId: String) {
        val client = apiClient ?: return
        scope.launch {
            runCatching {
                client.deleteSession(botId, sessionId)
                refreshSessions(botId)
            }
        }
    }

    companion object {
        internal const val RUN_STATUS_THROTTLE_MS = 120L

        internal fun mergeActiveRunStatus(
            current: List<ActiveRunInfo>,
            incoming: ActiveRunInfo,
        ): List<ActiveRunInfo> {
            val others = current.filterNot { it.runId == incoming.runId }
            return if (incoming.isTerminal) others else others + incoming
        }

        internal fun isSignificantRunTransition(
            existing: ActiveRunInfo?,
            incoming: ActiveRunInfo,
        ): Boolean {
            if (existing == null) return true
            if (existing.status != incoming.status) return true
            if (existing.botId != incoming.botId) return true
            if (existing.label != incoming.label) return true
            if (existing.toolCalls != incoming.toolCalls) return true
            if (existing.steps.size != incoming.steps.size) return true
            if (existing.thinking.isEmpty() && incoming.thinking.isNotEmpty()) return true
            if (existing.partialText.isEmpty() && incoming.partialText.isNotEmpty()) return true
            return false
        }

        fun defaultDeviceName(): String {
            val model = Build.MODEL?.trim().orEmpty()
            return if (model.isNotEmpty()) model else "Android Device"
        }
    }
}
