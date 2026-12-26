import Foundation
import Observation

public enum ConnectionStatus: Sendable, Equatable {
    case idle
    case probing
    case connecting
    case live
    case reconnecting
    case authRequired(String?)
    case offline(String)
}

public struct ThreadPaginationState: Sendable, Equatable {
    public var hasMoreBefore: Bool
    public var oldestCursor: String?
    public var isLoadingOlder: Bool

    public init(hasMoreBefore: Bool = false, oldestCursor: String? = nil, isLoadingOlder: Bool = false) {
        self.hasMoreBefore = hasMoreBefore
        self.oldestCursor = oldestCursor
        self.isLoadingOlder = isLoadingOlder
    }
}

public struct DesktopAlertEvent: Sendable, Equatable {
    public let id: String
    public let threadId: String
    public let title: String
    public let body: String
    public let isPermission: Bool
}

@MainActor
@Observable
public final class AppStore {
    // MARK: - Persisted Preferences
    public var profiles: [ServerProfile] = []
    public var activeProfileId: String?
    public var appearance: AppAppearance = .system {
        didSet { savePreferences() }
    }
    public var fontSize: FontSizeLevel = .standard {
        didSet { savePreferences() }
    }
    public var language: AppLanguage = .system {
        didSet { savePreferences() }
    }
    public var speechLocale: SpeechLocale = .auto {
        didSet { savePreferences() }
    }
    public var hotkeyPreset: HotkeyPreset = .optionSpace {
        didSet {
            savePreferences()
            onHotkeyChanged?(hotkeyPreset)
        }
    }
    public var notificationsEnabled: Bool = true {
        didSet { savePreferences() }
    }
    public var notificationSoundEnabled: Bool = true {
        didSet { savePreferences() }
    }
    public var dockBadgeEnabled: Bool = true {
        didSet {
            savePreferences()
            onUnreadChanged?(dockBadgeEnabled ? totalUnreadCount : 0)
        }
    }

    // MARK: - Connection & UI State
    public var connectionStatus: ConnectionStatus = .idle
    public var serverVersion: String = ""
    public private(set) var serverCapabilities: Set<String> = []
    public var serverHealth: HealthResponse?
    public var sidecarOrigin: SidecarOrigin = .unknown
    public var isStartingManagedSidecar: Bool = false
    public var detectedLegacyPluginVersion: String?
    public var showLegacyPluginNotice: Bool = false
    public var acpAvailable: Bool = false
    public var acpModels: [AcpModelInfo] = []
    public var acpProxyState: AcpProxyState?
    public var localSettings: LocalLlmSettingsPayload?
    public var modelProviders: [ModelProviderConfig] = []
    public var providerProbes: [String: ModelProviderProbeResult] = [:]
    public var providerPresets: [LocalLlmPresetInfo] = []
    public var localModels: [LocalModelItem] = []
    public var localLlmAvailable: Bool = false
    public var localLlmError: String?
    public var localWebSearchAvailable: Bool = false
    public var localToolsCatalog: LocalToolsCatalog? = nil
    public var isRefreshingEngineSettings: Bool = false
    public var isSavingLocalSettings: Bool = false
    public var isMutatingProvider: Bool = false
    public var isSavingAcpProxy: Bool = false
    public var acpProxyError: String?
    public var isWindowFocused: Bool = true

    public var entities: [Entity] = []
    public var selectedThreadId: String? = "chief"
    public var messagesByThread: [String: [ChatMessage]] = [:]
    public var paginationByThread: [String: ThreadPaginationState] = [:]
    public var sessionsByBot: [String: [BotSession]] = [:]
    public var isLoadingSessions: Bool = false
    public var activeRuns: [String: ActiveRun] = [:]
    public private(set) var runningThreadIds: Set<String> = []
    public private(set) var activeRunIdByThread: [String: String] = [:]
    public private(set) var runningCount: Int = 0
    public var pendingPermissions: [String: PendingPermission] = [:]
    public var permissionGrants: [PermissionGrant] = []
    public var permissionGrantsSupported: Bool = true
    public var scheduledJobs: [ScheduledJob] = []
    public var scheduledJobRuns: [ScheduledJobRun] = []
    public var scheduledJobApprovals: [ScheduledJobApproval] = []
    public var isMutatingJob: Bool = false
    public var composerDrafts: [String: String] = [:]
    public var pendingAttachments: [AttachmentItem] = []
    public var isUploadingAttachment: Bool = false
    public var isSending: Bool = false

    public var showOnboardingSheet: Bool = false
    public var onboardingInitialURI: ParsedPairingURI?
    public var settingsTab: SettingsTab = .appearance
    public var hostPairingInfo: PairingInfoResponse?
    public var activePairingCode: PairingCodeResponse?
    public var pairedDevices: [PairedDevice] = []
    public var isLoadingPairingInfo: Bool = false
    public var isGeneratingPairingCode: Bool = false
    public var pairingError: String?
    public var showInspector: Bool = false
    public var showCreateSheet: Bool = false
    public var lightboxImagePath: String?
    public var toastMessage: String?

    // MARK: - Hooks for platform shell (macOS / future iOS)
    public var onAlertNeeded: ((DesktopAlertEvent) -> Void)?
    public var onUnreadChanged: ((Int) -> Void)?
    public var onHotkeyChanged: ((HotkeyPreset) -> Void)?
    public var onEnsureManagedSidecar: (() async -> Result<Int, Error>)?
    public var onStartBuiltInSidecarOnPort: ((Int) async -> Result<Int, Error>)?
    public var onIsManagedSidecarRunning: (() -> Bool)?
    public var onRestartManagedSidecar: (() async -> Result<Int, Error>)?

    // MARK: - Internals
    private let secretStore: any SecretStoring
    private let defaults: UserDefaults
    private let sseClient: SSEClient
    private let clientId: String
    private var apiClient: AgyBotAPIClient?
    private var cacheStore: LocalCacheStore?
    private var sseTask: Task<Void, Never>?
    private var healthPollTask: Task<Void, Never>?
    private var syncCursor: Int = 0
    private var lastEventId: Int = 0
    private var serverInstanceId: String?
    private var notifiedMessageIds: Set<String> = []
    private var notifiedPermIds: Set<String> = []
    private var toastClearTask: Task<Void, Never>?
    private var hasBootstrappedOnce: Bool = false
    @ObservationIgnored private var pendingRunUpdates: [String: ActiveRun] = [:]
    @ObservationIgnored private var lastRunCommitAt: [String: Date] = [:]
    @ObservationIgnored private var runFlushTask: Task<Void, Never>?
    @ObservationIgnored private var runPromptPreviews: [String: String] = [:]

    private enum DefaultsKeys {
        static let profiles = "agybot.apple.profiles.v1"
        static let activeProfileId = "agybot.apple.activeProfileId.v1"
        static let appearance = "agybot.apple.appearance.v1"
        static let fontSize = "agybot.apple.fontSize.v1"
        static let language = "agybot.apple.language.v1"
        static let speechLocale = "agybot.apple.speechLocale.v1"
        static let hotkey = "agybot.apple.hotkey.v1"
        static let notifEnabled = "agybot.apple.notifEnabled.v1"
        static let notifSound = "agybot.apple.notifSound.v1"
        static let dockBadge = "agybot.apple.dockBadge.v1"
        static let clientId = "agybot.apple.clientId.v1"
        static let lastThreadId = "agybot.apple.lastThreadId.v1"
    }

    public init(
        secretStore: any SecretStoring = KeychainSecretStore(),
        defaults: UserDefaults = .standard
    ) {
        self.secretStore = secretStore
        self.defaults = defaults
        self.sseClient = SSEClient()

        if let existingCid = defaults.string(forKey: DefaultsKeys.clientId), !existingCid.isEmpty {
            self.clientId = existingCid
        } else {
            #if os(iOS)
            let cid = "ios_\(UUID().uuidString.prefix(12))"
            #else
            let cid = "mac_\(UUID().uuidString.prefix(12))"
            #endif
            defaults.set(cid, forKey: DefaultsKeys.clientId)
            self.clientId = cid
        }

        loadPreferences()
    }

    // MARK: - Computed Helpers

    public var activeProfile: ServerProfile? {
        guard let activeProfileId else { return nil }
        return profiles.first(where: { $0.id == activeProfileId })
    }

    public var selectedEntity: Entity? {
        guard let selectedThreadId else { return entities.first }
        return entities.first(where: { $0.id == selectedThreadId })
    }

    public var totalUnreadCount: Int {
        entities.reduce(0) { $0 + max(0, $1.unread) }
    }

    public var activeRunCount: Int {
        runningCount
    }

    public func currentAPIClient() -> AgyBotAPIClient? {
        apiClient
    }

    public func t(_ key: L10nKey, vars: [String: String] = [:]) -> String {
        L10n.text(key, lang: language, vars: vars)
    }

    public func entity(for id: String?) -> Entity? {
        guard let id else { return nil }
        return entities.first(where: { $0.id == id })
    }

    public static let requiredCapabilities: Set<String> = [
        "binary_uploads",
        "bot_sessions",
        "interrupt_send",
        "context_usage",
    ]

    public static func isCompatibleHost(_ health: HealthResponse) -> Bool {
        guard health.ok else { return false }
        guard (health.protocolVersion ?? 0) >= 1 else { return false }
        let caps = Set(health.capabilities ?? [])
        return requiredCapabilities.isSubset(of: caps)
    }

    public var activePort: Int? {
        guard let urlStr = activeProfile?.baseURL, let url = URL(string: urlStr) else { return nil }
        return url.port
    }

    public var isLocalHostConnected: Bool {
        guard apiClient != nil else { return false }
        return sidecarOrigin == .managedBuiltIn || sidecarOrigin == .externalPlugin || serverHealth?.isLocalHost == true
    }

    public func messages(for threadId: String) -> [ChatMessage] {
        messagesByThread[threadId] ?? []
    }

    public func contextUsage(for entity: Entity) -> ContextUsageInfo? {
        guard entity.kind != .group else { return nil }
        if let serverUsage = entity.contextUsage {
            return serverUsage
        }
        let defaultWin = entity.engine == .local ? 131_072 : 1_000_000
        return ContextUsageInfo(used: 0, windowSize: defaultWin, percent: 0, source: "fresh")
    }

    public func activeRuns(for threadId: String) -> [ActiveRun] {
        activeRuns.values
            .filter { $0.threadId == threadId && !$0.isTerminal }
            .sorted { ($0.startedAt ?? 0) < ($1.startedAt ?? 0) }
    }

    public func executingRuns(for threadId: String) -> [ActiveRun] {
        activeRuns(for: threadId).filter { !$0.isQueued }
    }

    public func queuedRuns(for threadId: String) -> [ActiveRun] {
        activeRuns(for: threadId).filter(\.isQueued)
    }

    public func previewText(for run: ActiveRun) -> String {
        if let explicit = run.promptPreview?.trimmingCharacters(in: .whitespacesAndNewlines), !explicit.isEmpty {
            return explicit
        }
        if let cached = runPromptPreviews[run.runId], !cached.isEmpty {
            return cached
        }
        let threadMessages = messages(for: run.threadId)
        if let msgId = run.userMessageId, let match = threadMessages.first(where: { $0.id == msgId }) {
            let trimmed = match.text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty { return trimmed }
            if let firstAtt = match.attachments.first { return "[\(firstAtt.name)]" }
        }
        return run.label ?? ""
    }

    public func pendingPermissions(for threadId: String) -> [PendingPermission] {
        pendingPermissions.values
            .filter { ($0.threadId.isEmpty ? ($0.botId ?? "") : $0.threadId) == threadId }
            .sorted { ($0.createdAt ?? 0) < ($1.createdAt ?? 0) }
    }

    public func showToast(_ message: String) {
        toastMessage = message
        toastClearTask?.cancel()
        toastClearTask = Task {
            try? await Task.sleep(nanoseconds: 2_800_000_000)
            if !Task.isCancelled {
                toastMessage = nil
            }
        }
    }

    // MARK: - Startup & Profile Lifecycle

    public func start() async {
        onHotkeyChanged?(hotkeyPreset)

        #if os(iOS)
        if let profile = activeProfile ?? profiles.first {
            await connect(to: profile)
        } else {
            connectionStatus = .idle
            showOnboardingSheet = true
        }
        #else
        // If user explicitly saved a remote profile as active, connect to it directly
        if let profile = activeProfile, profile.kind == .remote {
            await connect(to: profile)
            return
        }

        await resolveLocalEngineAndConnect()
        #endif
    }

    public func resumeFromBackground() async {
        if let profile = activeProfile, let client = apiClient {
            if case .authRequired = connectionStatus {
                await connect(to: profile)
                return
            }
            if case .offline = connectionStatus {
                await connect(to: profile)
                return
            }
            await hydrateFromServer(forceBootstrap: entities.isEmpty || syncCursor == 0)
            if sseTask == nil {
                let baseURL = await client.currentBaseURL()
                let token = await client.currentToken()
                startSSE(baseURL: baseURL, token: token)
                startHealthPolling()
            }
        } else if let profile = activeProfile ?? profiles.first {
            await connect(to: profile)
        }
    }

    public func suspendForBackground() {
        disconnectSSE()
    }

    /// Single-protocol local engine resolver:
    /// 1. If :8790 already hosts a compatible v0.3.2+ Antigravity Plugin -> reuse it (zero duplicate process).
    /// 2. If :8790 is occupied by a legacy v0.2.x plugin -> launch Mac Built-in Engine on :8792 & show upgrade hint.
    /// 3. If :8790 is free -> launch Mac Built-in Engine directly on :8790.
    public func resolveLocalEngineAndConnect() async {
        connectionStatus = .probing
        detectedLegacyPluginVersion = nil
        showLegacyPluginNotice = false

        let pluginPort = 8790
        let builtInFallbackPort = 8792
        let pluginProfile = ServerProfile(
            id: "local-default-8790",
            name: "\(t(.engineBadgePlugin)) (:\(pluginPort))",
            baseURL: "http://127.0.0.1:\(pluginPort)",
            kind: .local,
            requiresToken: false
        )

        if let pluginURL = URL(string: pluginProfile.baseURL) {
            let probe = AgyBotAPIClient(baseURL: pluginURL)
            if let health = try? await probe.health(timeout: 1.5), health.ok {
                if Self.isCompatibleHost(health) {
                    pruneStaleFallbackLocalProfiles(keeping: pluginProfile.id)
                    upsertProfile(pluginProfile)
                    sidecarOrigin = .externalPlugin
                    await connect(to: pluginProfile)
                    return
                }
                // Legacy v0.2.x plugin is occupying :8790 -> auto-start Built-in v0.3.2 engine on :8792
                detectedLegacyPluginVersion = health.version ?? "0.2.x"
                showLegacyPluginNotice = true
                if await startBuiltInSidecarAndConnect(port: builtInFallbackPort) {
                    return
                }
                connectionStatus = .offline(
                    t(.incompatibleHostError, vars: ["ver": detectedLegacyPluginVersion ?? "0.2.x"])
                )
                return
            }
        }

        // :8790 is free -> launch Built-in Engine directly on :8790 and clean up stale :8792 fallback profiles
        pruneStaleFallbackLocalProfiles(keeping: "local_managed_\(pluginPort)")
        if await startBuiltInSidecarAndConnect(port: pluginPort) {
            return
        }

        if case .offline = connectionStatus {
            // Preserve diagnostic message from managed launcher
        } else {
            connectionStatus = .offline("Local sidecar not detected on 127.0.0.1:8790")
        }
        showOnboardingSheet = true
    }

    private func pruneStaleFallbackLocalProfiles(keeping keepId: String) {
        let before = profiles.count
        profiles.removeAll { p in
            p.kind == .local && p.id != keepId && (p.id == "local_managed_8792" || p.id == "local-default-8790")
        }
        if profiles.count != before {
            saveProfiles()
        }
    }

    @discardableResult
    private func startBuiltInSidecarAndConnect(port: Int) async -> Bool {
        let launcher = onStartBuiltInSidecarOnPort
        guard let launcher else {
            if let ensureManaged = onEnsureManagedSidecar {
                isStartingManagedSidecar = true
                connectionStatus = .connecting
                let res = await ensureManaged()
                isStartingManagedSidecar = false
                if case .success(let actualPort) = res {
                    let profile = ServerProfile(
                        id: "local_managed_\(actualPort)",
                        name: "\(t(.engineBadgeBuiltIn)) (:\(actualPort))",
                        baseURL: "http://127.0.0.1:\(actualPort)",
                        kind: .local,
                        requiresToken: false
                    )
                    upsertProfile(profile)
                    sidecarOrigin = .managedBuiltIn
                    await connect(to: profile)
                    return true
                }
            }
            return false
        }
        isStartingManagedSidecar = true
        connectionStatus = .connecting
        let result = await launcher(port)
        isStartingManagedSidecar = false
        switch result {
        case .success(let actualPort):
            let profile = ServerProfile(
                id: "local_managed_\(actualPort)",
                name: "\(t(.engineBadgeBuiltIn)) (:\(actualPort))",
                baseURL: "http://127.0.0.1:\(actualPort)",
                kind: .local,
                requiresToken: false
            )
            upsertProfile(profile)
            sidecarOrigin = .managedBuiltIn
            await connect(to: profile)
            return true
        case .failure(let err):
            connectionStatus = .offline(err.localizedDescription)
            return false
        }
    }

    public func refreshServerHealth() async {
        guard let apiClient else { return }
        if let health = try? await apiClient.health(timeout: 3.5) {
            if serverHealth != health {
                serverHealth = health
            }
            if let caps = health.capabilities {
                serverCapabilities = Set(caps)
            }
            if let avail = health.acpAvailable {
                acpAvailable = avail
            }
        }
    }

    public func restartSidecar() async {
        if sidecarOrigin == .managedBuiltIn, let restartManaged = onRestartManagedSidecar {
            showToast(t(.startingManagedSidecar))
            let result = await restartManaged()
            switch result {
            case .success(let port):
                let profile = ServerProfile(
                    id: "local_managed_\(port)",
                    name: "\(t(.engineBadgeBuiltIn)) (:\(port))",
                    baseURL: "http://127.0.0.1:\(port)",
                    kind: .local,
                    requiresToken: false
                )
                upsertProfile(profile)
                await connect(to: profile)
            case .failure(let err):
                showToast(err.localizedDescription)
            }
            return
        }
        guard let apiClient else { return }
        do {
            try await apiClient.restartSidecar()
            showToast("Restarting sidecar...")
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            if let profile = activeProfile {
                await connect(to: profile)
            }
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func connect(to profile: ServerProfile) async {
        disconnectSSE()
        activeProfileId = profile.id
        saveProfiles()

        guard let url = URL(string: profile.baseURL) else {
            connectionStatus = .offline("Invalid URL: \(profile.baseURL)")
            return
        }

        if isLoopbackURL(url) {
            let isManaged = profile.id.hasPrefix("local_managed_") || (onIsManagedSidecarRunning?() == true && url.port != 8790)
            sidecarOrigin = isManaged ? .managedBuiltIn : .externalPlugin
        } else {
            sidecarOrigin = .remote
        }

        let token = secretStore.loadToken(for: profile.id)
        let client = AgyBotAPIClient(baseURL: url, token: token)
        self.apiClient = client
        self.serverCapabilities.removeAll()
        self.serverHealth = nil
        self.acpProxyState = nil
        self.localSettings = nil
        self.modelProviders = []
        self.providerProbes = [:]
        self.localLlmError = nil
        self.acpProxyError = nil
        self.hostPairingInfo = nil
        self.activePairingCode = nil
        self.pairedDevices = []
        self.pairingError = nil
        self.activeRuns.removeAll()
        self.pendingRunUpdates.removeAll()
        self.lastRunCommitAt.removeAll()
        self.runPromptPreviews.removeAll()
        self.runFlushTask?.cancel()
        self.runFlushTask = nil
        syncRunningThreadIndex()
        self.pendingPermissions.removeAll()
        self.permissionGrants = []
        self.permissionGrantsSupported = true
        self.scheduledJobs = []
        self.scheduledJobRuns = []
        self.scheduledJobApprovals = []
        self.hasBootstrappedOnce = false
        self.connectionStatus = .connecting

        // 1. 0ms Cold Start from GRDB Local SQLite Cache
        do {
            let cachePath = LocalCacheStore.defaultCachePath(for: profile.id)
            let store = try LocalCacheStore(path: cachePath)
            self.cacheStore = store
            let cached = try await store.loadSnapshot(messagesPerThreadLimit: 60)
            if !cached.entities.isEmpty {
                self.entities = cached.entities
                self.messagesByThread = cached.messagesByThread
                for (tid, meta) in cached.threadMeta {
                    self.paginationByThread[tid] = ThreadPaginationState(
                        hasMoreBefore: meta.hasMoreBefore,
                        oldestCursor: meta.oldestCursor,
                        isLoadingOlder: false
                    )
                }
                self.syncCursor = cached.syncCursor
                self.lastEventId = cached.lastEventId
                self.serverInstanceId = cached.serverInstanceId
                restoreSelectedThread()
                notifyUnreadBadge()
            }
        } catch {
            self.cacheStore = nil
        }

        // 2. Network Hydration: enforce single canonical v0.3.2+ protocol (zero dual-protocol fallbacks)
        let probeTimeout: TimeInterval = isLoopbackURL(url) ? 3.0 : 5.0
        if let health = try? await client.health(timeout: probeTimeout) {
            serverHealth = health
            serverCapabilities = Set(health.capabilities ?? [])
            if let avail = health.acpAvailable {
                acpAvailable = avail
            }
            if !Self.isCompatibleHost(health) {
                let ver = health.version ?? "0.2.x"
                if isLoopbackURL(url) && !profile.id.hasPrefix("local_managed_") {
                    detectedLegacyPluginVersion = ver
                    showLegacyPluginNotice = true
                    showToast(t(.incompatibleHostError, vars: ["ver": ver]))
                    _ = await startBuiltInSidecarAndConnect(port: 8792)
                    return
                }
                connectionStatus = .offline(t(.incompatibleHostError, vars: ["ver": ver]))
                return
            }
        }
        await hydrateFromServer(forceBootstrap: entities.isEmpty || syncCursor == 0)

        // 3. Start native URLSession.bytes SSE stream & background health refresh
        if case .authRequired = connectionStatus { return }
        if case .offline = connectionStatus { return }
        startSSE(baseURL: url, token: token)
        startHealthPolling()
    }

    public func hydrateFromServer(forceBootstrap: Bool = false) async {
        guard let apiClient else { return }
        do {
            if !forceBootstrap && syncCursor > 0 && !entities.isEmpty {
                var currentSince = syncCursor
                var pages = 0
                while pages < 10 {
                    let delta = try await apiClient.sync(since: currentSince, limit: 200)
                    let instanceChanged =
                        serverInstanceId != nil && serverInstanceId != delta.serverInstanceId
                    applySyncDelta(delta)
                    try? await cacheStore?.applySyncDelta(delta)
                    if instanceChanged {
                        // Server restarted — also refresh full bootstrap metadata once
                        try await runFullBootstrap(apiClient)
                        break
                    }
                    if !delta.hasMore { break }
                    currentSince = delta.nextCursor
                    pages += 1
                }
            } else {
                try await runFullBootstrap(apiClient)
            }
            connectionStatus = .live
            markProfileConnected()
        } catch let apiErr as APIError {
            switch apiErr {
            case .authRequired, .invalidToken:
                connectionStatus = .authRequired(apiErr.localizedDescription)
                showOnboardingSheet = true
            default:
                connectionStatus = .offline(apiErr.localizedDescription)
            }
        } catch {
            connectionStatus = .offline(error.localizedDescription)
        }
    }

    private func runFullBootstrap(_ client: AgyBotAPIClient) async throws {
        let boot = try await client.bootstrap(messagesLimit: 50)
        applyBootstrap(boot)
        try? await cacheStore?.saveBootstrap(boot)
    }

    private func applyBootstrap(_ boot: BootstrapResponse) {
        serverVersion = boot.version ?? ""
        serverInstanceId = boot.serverInstanceId
        if let cursor = boot.syncCursor {
            syncCursor = cursor
        }
        acpAvailable = boot.acpAvailable ?? false
        acpModels = boot.acpModels ?? []
        if let proxy = boot.acpProxy {
            acpProxyState = proxy
        }
        if let locSet = boot.localSettings {
            localSettings = locSet
            if !locSet.presets.isEmpty { providerPresets = locSet.presets }
        }
        if let provs = boot.modelProviders {
            modelProviders = provs
        }
        localWebSearchAvailable = boot.localWebSearchAvailable ?? false
        localToolsCatalog = boot.localToolsCatalog
        applyLocalLlmPayload(boot.localLlm)

        entities = Entity.sortRoster(boot.entities)
        var nextMsgs: [String: [ChatMessage]] = [:]
        var nextPages: [String: ThreadPaginationState] = [:]
        for entity in entities {
            let list = boot.messagesByThread[entity.id] ?? []
            nextMsgs[entity.id] = list.map { m in
                if !hasBootstrappedOnce { notifiedMessageIds.insert(m.id) }
                var copy = m
                if copy.threadId.isEmpty { copy.threadId = entity.id }
                return copy
            }
            let meta = boot.threadMeta?[entity.id]
            nextPages[entity.id] = ThreadPaginationState(
                hasMoreBefore: meta?.hasMoreBefore ?? false,
                oldestCursor: meta?.oldestCursor ?? list.first.map { String($0.seq) },
                isLoadingOlder: false
            )
        }
        messagesByThread = nextMsgs
        paginationByThread = nextPages

        activeRuns.removeAll()
        pendingRunUpdates.removeAll()
        for run in boot.activeRuns ?? [] where !run.isTerminal {
            activeRuns[run.runId] = run
        }
        syncRunningThreadIndex()

        pendingPermissions.removeAll()
        for perm in boot.pendingPermissions ?? [] {
            pendingPermissions[perm.id] = perm
            if !hasBootstrappedOnce { notifiedPermIds.insert(perm.id) }
        }
        permissionGrants = boot.permissionGrants ?? []
        permissionGrantsSupported = true
        scheduledJobs = boot.scheduledJobs ?? []
        scheduledJobRuns = boot.scheduledJobRuns ?? []
        scheduledJobApprovals = boot.scheduledJobApprovals ?? []

        hasBootstrappedOnce = true
        restoreSelectedThread()
        notifyUnreadBadge()
        if let activeId = selectedThreadId, let ent = entity(for: activeId), ent.unread > 0, isWindowFocused {
            Task { await markThreadRead(activeId) }
        }
    }

    private func applySyncDelta(_ delta: SyncResponse) {
        serverInstanceId = delta.serverInstanceId
        lastEventId = max(lastEventId, delta.latestEventId)
        syncCursor = delta.hasMore ? delta.nextCursor : delta.syncCursor

        for cleared in delta.clearedThreads {
            messagesByThread[cleared.threadId] = []
            paginationByThread[cleared.threadId] = ThreadPaginationState()
        }

        entities = Entity.sortRoster(delta.entities)
        for msg in delta.messages {
            upsertMessageInMemory(msg)
        }

        activeRuns.removeAll()
        pendingRunUpdates.removeAll()
        for run in delta.activeRuns where !run.isTerminal {
            activeRuns[run.runId] = run
        }
        syncRunningThreadIndex()

        pendingPermissions.removeAll()
        for perm in delta.pendingPermissions {
            pendingPermissions[perm.id] = perm
        }
        if let grants = delta.permissionGrants {
            permissionGrants = grants
            permissionGrantsSupported = true
        }

        restoreSelectedThread()
        notifyUnreadBadge()
    }

    // MARK: - SSE Live Stream

    private func startSSE(baseURL: URL, token: String?) {
        disconnectSSE()
        let stream = sseClient.stream(
            baseURL: baseURL,
            token: token,
            clientId: clientId,
            initialLastEventId: lastEventId > 0 ? lastEventId : nil
        )
        sseTask = Task { [weak self] in
            for await packet in stream {
                guard let self, !Task.isCancelled else { break }
                if let fid = packet.eventId {
                    self.lastEventId = max(self.lastEventId, fid)
                    try? await self.cacheStore?.saveLastEventId(self.lastEventId)
                }
                await self.handleSSEEvent(packet.event)
            }
        }
    }

    public func disconnectSSE() {
        sseTask?.cancel()
        sseTask = nil
        healthPollTask?.cancel()
        healthPollTask = nil
    }

    private func startHealthPolling() {
        healthPollTask?.cancel()
        healthPollTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 20_000_000_000)
                guard let self, !Task.isCancelled else { break }
                await self.refreshServerHealth()
            }
        }
    }

    private func handleSSEEvent(_ event: SSEEvent) async {
        switch event {
        case .ready(let payload):
            connectionStatus = .live
            if let latest = payload.latestEventId {
                lastEventId = max(lastEventId, latest)
            }
            let instanceChanged =
                serverInstanceId != nil && payload.serverInstanceId != nil && serverInstanceId != payload.serverInstanceId
            if let inst = payload.serverInstanceId {
                serverInstanceId = inst
            }
            if payload.syncRequired == true || instanceChanged {
                await hydrateFromServer(forceBootstrap: instanceChanged)
            }

        case .ping:
            if connectionStatus != .live { connectionStatus = .live }

        case .messageAdded(let threadId, var message):
            if message.threadId.isEmpty { message.threadId = threadId }
            let isBotFinal = !message.isUser && !message.isRoutingTrace && !message.isStreaming
            if isBotFinal {
                // Atomically retire the matching live streaming run in the same MainActor tick so
                // LiveRunStreamSection and the final MessageBubbleView never stack double-height.
                let matchingRunIds = activeRuns.values
                    .filter { run in
                        run.threadId == threadId
                            && !run.isQueued
                            && (message.senderId == nil || run.botId == nil || run.botId == message.senderId)
                    }
                    .map(\.runId)
                if !matchingRunIds.isEmpty {
                    for rid in matchingRunIds {
                        activeRuns.removeValue(forKey: rid)
                        pendingRunUpdates.removeValue(forKey: rid)
                        lastRunCommitAt.removeValue(forKey: rid)
                        runPromptPreviews.removeValue(forKey: rid)
                    }
                    syncRunningThreadIndex()
                }
            }
            upsertMessageInMemory(message)
            try? await cacheStore?.upsertMessage(message)
            if message.updatedSeq > syncCursor { syncCursor = message.updatedSeq }

            if isBotFinal && !notifiedMessageIds.contains(message.id) {
                notifiedMessageIds.insert(message.id)
                let viewing = isWindowFocused && selectedThreadId == threadId
                if viewing {
                    Task { await markThreadRead(threadId) }
                } else if notificationsEnabled {
                    let title = entity(for: message.senderId ?? threadId)?.name ?? "Agy Bot"
                    onAlertNeeded?(
                        DesktopAlertEvent(
                            id: message.id,
                            threadId: threadId,
                            title: title,
                            body: String(message.text.prefix(140)),
                            isPermission: false
                        )
                    )
                }
            }

        case .messageUpdated(let threadId, var message):
            if message.threadId.isEmpty { message.threadId = threadId }
            upsertMessageInMemory(message)
            try? await cacheStore?.upsertMessage(message)
            if message.updatedSeq > syncCursor { syncCursor = message.updatedSeq }

        case .threadCleared(let threadId, let updatedEntity):
            messagesByThread[threadId] = []
            paginationByThread[threadId] = ThreadPaginationState()
            activeRuns = activeRuns.filter { $0.value.threadId != threadId }
            pendingRunUpdates = pendingRunUpdates.filter { $0.value.threadId != threadId }
            syncRunningThreadIndex()
            if let updatedEntity {
                upsertEntityInMemory(updatedEntity)
                try? await cacheStore?.upsertEntity(updatedEntity)
            }
            try? await cacheStore?.clearThread(id: threadId)
            notifyUnreadBadge()

        case .entityUpdated(let entity):
            let merged = upsertEntityInMemory(entity)
            try? await cacheStore?.upsertEntity(merged)
            if isWindowFocused && selectedThreadId == merged.id && merged.unread > 0 {
                Task { await markThreadRead(merged.id) }
            }
            notifyUnreadBadge()

        case .botCreated(let entity):
            upsertEntityInMemory(entity)
            try? await cacheStore?.upsertEntity(entity)
            notifyUnreadBadge()

        case .botDeleted(let id):
            entities.removeAll { $0.id == id }
            messagesByThread.removeValue(forKey: id)
            paginationByThread.removeValue(forKey: id)
            try? await cacheStore?.deleteEntity(id: id)
            if selectedThreadId == id {
                selectedThreadId = entities.first?.id
            }
            notifyUnreadBadge()

        case .runStatus(let run):
            applyIncomingRunStatus(run)

        case .permissionRequest(let perm):
            pendingPermissions[perm.id] = perm
            if !notifiedPermIds.contains(perm.id) && notificationsEnabled {
                notifiedPermIds.insert(perm.id)
                let botName = perm.botName ?? entity(for: perm.botId ?? perm.threadId)?.name ?? "Agy Bot"
                onAlertNeeded?(
                    DesktopAlertEvent(
                        id: perm.id,
                        threadId: perm.threadId,
                        title: "\(botName) — \(t(.permissionTitle))",
                        body: perm.displayTitle,
                        isPermission: true
                    )
                )
            }

        case .permissionResolved(let resolved):
            pendingPermissions.removeValue(forKey: resolved.id)

        case .permissionGrantsChanged(let grants):
            permissionGrants = grants
            permissionGrantsSupported = true

        case .permissionAutoGranted(let payload):
            if let gid = payload.grantId,
               let idx = permissionGrants.firstIndex(where: { $0.id == gid }) {
                var updated = permissionGrants[idx]
                updated.hitCount = payload.hitCount ?? (updated.hitCount + 1)
                if let usedAt = payload.lastUsedAt {
                    updated.lastUsedAt = usedAt
                }
                permissionGrants[idx] = updated
            }

        case .authRevoked:
            disconnectSSE()
            connectionStatus = .authRequired(t(.authRevokedNotice))
            showOnboardingSheet = true

        case .authTokensUpdated:
            if isLocalHostConnected {
                Task { await self.handleHostTokensUpdated() }
            }

        case .localSettingsUpdated(let payload):
            localSettings = payload
            if !payload.presets.isEmpty { providerPresets = payload.presets }
            applyLocalLlmPayload(payload.localLlm)

        case .modelProvidersUpdated(let payload):
            modelProviders = payload.providers
            if let presets = payload.presets, !presets.isEmpty { providerPresets = presets }
            applyLocalLlmPayload(payload.localLlm)

        case .acpProxyUpdated(let proxy):
            acpProxyState = proxy
            if var h = serverHealth {
                h.acpProxy = proxy
                serverHealth = h
            }

        case .jobsUpdated(let jobs):
            scheduledJobs = jobs

        case .jobRunUpdated(let run):
            if let idx = scheduledJobRuns.firstIndex(where: { $0.id == run.id }) {
                scheduledJobRuns[idx] = run
            } else {
                scheduledJobRuns.insert(run, at: 0)
                if scheduledJobRuns.count > 60 {
                    scheduledJobRuns = Array(scheduledJobRuns.prefix(60))
                }
            }

        case .jobApprovalUpdated(let pending):
            scheduledJobApprovals = pending

        case .superseded(let reason):
            if reason != "replaced" {
                connectionStatus = .reconnecting
            }

        case .disconnected:
            if case .authRequired = connectionStatus { return }
            connectionStatus = .reconnecting

        case .unknown:
            break
        }
    }

    // MARK: - Pairing & Profile Management

    public func refreshHostPairingData() async {
        guard let apiClient, isLocalHostConnected else {
            hostPairingInfo = nil
            pairedDevices = []
            pairingError = nil
            return
        }
        isLoadingPairingInfo = true
        pairingError = nil
        defer { isLoadingPairingInfo = false }
        do {
            async let infoTask = apiClient.fetchPairingInfo()
            async let devicesTask = apiClient.listPairedDevices()
            let (info, devices) = try await (infoTask, devicesTask)
            self.hostPairingInfo = info
            self.pairedDevices = devices
        } catch {
            self.pairingError = error.localizedDescription
        }
    }

    public func generateHostPairingCode(url: String? = nil, label: String? = nil, ttlSeconds: Int = 300) async {
        guard let apiClient, isLocalHostConnected else { return }
        isGeneratingPairingCode = true
        pairingError = nil
        defer { isGeneratingPairingCode = false }
        do {
            let codeRes = try await apiClient.createPairingCode(
                url: url,
                hostName: hostPairingInfo?.hostName,
                label: label,
                ttlSeconds: ttlSeconds
            )
            self.activePairingCode = codeRes
        } catch {
            self.pairingError = error.localizedDescription
            showToast(error.localizedDescription)
        }
    }

    public func revokePairedDevice(id: String) async {
        guard let apiClient, isLocalHostConnected else { return }
        do {
            try await apiClient.revokePairedDevice(id: id)
            pairedDevices = try await apiClient.listPairedDevices()
            showToast(t(.pairingRevokedToast))
        } catch {
            pairingError = error.localizedDescription
            showToast(error.localizedDescription)
        }
    }

    private func handleHostTokensUpdated() async {
        guard let apiClient, isLocalHostConnected else { return }
        let previousActiveIds = Set(pairedDevices.filter(\.active).map(\.id))
        do {
            let updated = try await apiClient.listPairedDevices()
            let newlyPaired = updated.filter { $0.active && !previousActiveIds.contains($0.id) }
            self.pairedDevices = updated
            if let newest = newlyPaired.first {
                self.activePairingCode = nil
                showToast(t(.pairingNewDeviceToast, vars: ["name": newest.name]))
            }
        } catch {
            // Silent ignore on background refresh
        }
    }

    public func handleIncomingURL(_ url: URL) {
        guard let parsed = try? PairingURIParser.parse(url.absoluteString) else { return }
        onboardingInitialURI = parsed
        showOnboardingSheet = true
    }

    public func pairAndAddProfile(
        baseURLString: String,
        pairingCode: String,
        deviceName: String,
        profileName: String? = nil
    ) async throws -> ServerProfile {
        guard let normalized = ServerProfile.normalizeBaseURL(baseURLString),
              let url = URL(string: normalized) else {
            throw APIError.invalidURL(baseURLString)
        }
        let tempClient = AgyBotAPIClient(baseURL: url)
        let cleanDevice = deviceName.trimmingCharacters(in: .whitespacesAndNewlines)
        #if os(macOS)
        let pairPlatform = "macos"
        let fallbackHost = Host.current().localizedName ?? "Mac Client"
        #elseif os(iOS)
        let pairPlatform = "ios"
        let fallbackHost = "iPhone"
        #else
        let pairPlatform = "apple"
        let fallbackHost = "Apple Client"
        #endif
        let effectiveDevice = cleanDevice.isEmpty ? fallbackHost : cleanDevice
        let exchanged = try await tempClient.exchangePairingCode(
            code: pairingCode.trimmingCharacters(in: .whitespacesAndNewlines),
            deviceName: effectiveDevice,
            platform: pairPlatform
        )

        let displayName = (profileName ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let finalName = displayName.isEmpty ? (url.host ?? normalized) : displayName
        let kind: ServerProfileKind = isLoopbackURL(url) ? .local : .remote

        let profile = ServerProfile(
            id: "srv_\(UUID().uuidString.prefix(10))",
            name: finalName,
            baseURL: normalized,
            kind: kind,
            deviceId: exchanged.device.id,
            deviceName: exchanged.device.name,
            tokenPrefix: exchanged.device.tokenPrefix,
            requiresToken: true,
            lastConnectedAt: Date()
        )
        try secretStore.saveToken(exchanged.token, for: profile.id)
        upsertProfile(profile)
        showOnboardingSheet = false
        onboardingInitialURI = nil
        await connect(to: profile)
        return profile
    }

    public func addManualProfile(
        name: String,
        baseURLString: String,
        token: String?
    ) async throws -> ServerProfile {
        guard let normalized = ServerProfile.normalizeBaseURL(baseURLString),
              let url = URL(string: normalized) else {
            throw APIError.invalidURL(baseURLString)
        }
        let cleanToken = token?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let probeClient = AgyBotAPIClient(baseURL: url, token: cleanToken.isEmpty ? nil : cleanToken)
        let health = try await probeClient.health(timeout: 5)
        if health.authRequired == true && health.authenticated != true {
            throw APIError.authRequired
        }
        if !cleanToken.isEmpty {
            // Verify token works against /api/bootstrap?messagesLimit=0
            _ = try await probeClient.bootstrap(messagesLimit: 0)
        }

        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let profile = ServerProfile(
            id: "srv_\(UUID().uuidString.prefix(10))",
            name: cleanName.isEmpty ? (url.host ?? normalized) : cleanName,
            baseURL: normalized,
            kind: isLoopbackURL(url) ? .local : .remote,
            tokenPrefix: cleanToken.isEmpty ? nil : String(cleanToken.prefix(14)),
            requiresToken: !cleanToken.isEmpty,
            lastConnectedAt: Date()
        )
        if !cleanToken.isEmpty {
            try secretStore.saveToken(cleanToken, for: profile.id)
        }
        upsertProfile(profile)
        showOnboardingSheet = false
        await connect(to: profile)
        return profile
    }

    public func removeProfile(_ profile: ServerProfile) async {
        secretStore.deleteToken(for: profile.id)
        profiles.removeAll { $0.id == profile.id }
        saveProfiles()
        if activeProfileId == profile.id {
            if let next = profiles.first {
                await connect(to: next)
            } else {
                disconnectSSE()
                activeProfileId = nil
                entities = []
                messagesByThread = [:]
                pendingPermissions.removeAll()
                permissionGrants = []
                permissionGrantsSupported = true
                connectionStatus = .offline("No server configured")
                showOnboardingSheet = true
            }
        }
    }

    public func clearLocalCache() async {
        try? await cacheStore?.clearAll()
        syncCursor = 0
        lastEventId = 0
        showToast(t(.cacheCleared))
        if activeProfile != nil {
            await hydrateFromServer(forceBootstrap: true)
        }
    }

    // MARK: - User Actions (Threads, Messages, Bots, Permissions)

    public func selectThread(_ threadId: String) {
        selectedThreadId = threadId
        defaults.set(threadId, forKey: DefaultsKeys.lastThreadId)
        if let ent = entity(for: threadId), ent.unread > 0 {
            Task { await markThreadRead(threadId) }
        }
        if messagesByThread[threadId] == nil {
            Task { await loadLatestThreadMessages(threadId) }
        }
    }

    public func loadLatestThreadMessages(_ threadId: String) async {
        guard let apiClient else { return }
        do {
            let page = try await apiClient.fetchMessages(threadId: threadId, limit: 50)
            messagesByThread[threadId] = page.messages
            paginationByThread[threadId] = ThreadPaginationState(
                hasMoreBefore: page.hasMoreBefore,
                oldestCursor: page.oldestCursor,
                isLoadingOlder: false
            )
            try? await cacheStore?.saveOlderPage(page)
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func loadOlderMessages(for threadId: String) async {
        guard let apiClient else { return }
        var pState = paginationByThread[threadId] ?? ThreadPaginationState()
        guard pState.hasMoreBefore, let cursor = pState.oldestCursor, !pState.isLoadingOlder else { return }
        pState.isLoadingOlder = true
        paginationByThread[threadId] = pState

        do {
            let page = try await apiClient.fetchMessages(threadId: threadId, before: cursor, limit: 50)
            let existing = messagesByThread[threadId] ?? []
            let existingIds = Set(existing.map(\.id))
            let prepended = page.messages.filter { !existingIds.contains($0.id) }
            messagesByThread[threadId] = prepended + existing
            paginationByThread[threadId] = ThreadPaginationState(
                hasMoreBefore: page.hasMoreBefore,
                oldestCursor: page.oldestCursor ?? prepended.first.map { String($0.seq) },
                isLoadingOlder: false
            )
            try? await cacheStore?.saveOlderPage(page)
        } catch {
            pState.isLoadingOlder = false
            paginationByThread[threadId] = pState
            showToast(error.localizedDescription)
        }
    }

    public func increaseFontSize() {
        fontSize = fontSize.stepped(by: 1)
    }

    public func decreaseFontSize() {
        fontSize = fontSize.stepped(by: -1)
    }

    public func resetFontSize() {
        fontSize = .standard
    }

    public func executeSlashCommand(_ command: SlashCommand, in threadId: String) async {
        composerDrafts[threadId] = ""
        switch command.action {
        case .newSession:
            guard entity(for: threadId)?.kind != .group else { return }
            await startNewSession(for: threadId)
        case .resetThread:
            await clearThreadHistory(id: threadId)
            showToast(t(.threadClearedToast))
        case .stopRun:
            if let run = activeRuns(for: threadId).first {
                await cancelRun(run.runId)
                showToast(t(.runStoppedToast))
            } else {
                showToast(t(.noActiveRunToast))
            }
        }
    }

    // MARK: - Bot Multi-Session Lifecycle (/new Archive + History Switching)

    public func loadSessions(for botId: String) async {
        guard let apiClient else { return }
        isLoadingSessions = true
        defer { isLoadingSessions = false }
        do {
            let list = try await apiClient.listBotSessions(botId: botId)
            sessionsByBot[botId] = list
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func startNewSession(for botId: String) async {
        guard let apiClient else { return }
        do {
            let res = try await apiClient.createNewBotSession(botId: botId)
            messagesByThread[botId] = []
            paginationByThread[botId] = ThreadPaginationState()
            if let ent = res.entity {
                upsertEntityInMemory(ent)
                try? await cacheStore?.upsertEntity(ent)
            }
            await loadSessions(for: botId)
            showToast(t(.newSessionStartedToast))
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func activateSession(_ session: BotSession, for botId: String) async {
        guard let apiClient else { return }
        do {
            let res = try await apiClient.activateBotSession(botId: botId, sessionId: session.id)
            if let msgs = res.messages {
                messagesByThread[botId] = msgs
            }
            paginationByThread[botId] = ThreadPaginationState()
            if let ent = res.entity {
                upsertEntityInMemory(ent)
                try? await cacheStore?.upsertEntity(ent)
            }
            await loadSessions(for: botId)
            showToast(t(.sessionSwitchedToast))
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func deleteSession(_ session: BotSession, for botId: String) async {
        guard !session.isActive, let apiClient else { return }
        do {
            try await apiClient.deleteBotSession(botId: botId, sessionId: session.id)
            await loadSessions(for: botId)
            showToast(t(.sessionDeletedToast))
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func sendCurrentMessage(mode: MessageSendMode = .queue) async {
        guard let apiClient, let threadId = selectedThreadId else { return }
        let rawText = composerDrafts[threadId] ?? ""
        let trimmed = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
        let attachments = pendingAttachments
        guard !trimmed.isEmpty || !attachments.isEmpty else { return }

        if attachments.isEmpty, let matchedCmd = SlashCommandCatalog.exactMatch(for: trimmed) {
            await executeSlashCommand(matchedCmd, in: threadId)
            return
        }

        let wasBusy = runningThreadIds.contains(threadId)
        composerDrafts[threadId] = ""
        pendingAttachments = []
        isSending = true
        defer { isSending = false }

        do {
            let res = try await apiClient.sendMessage(
                threadId: threadId,
                text: trimmed,
                attachments: attachments,
                lang: language.resolvedCode,
                mode: mode
            )
            if let runId = res.runId {
                let preview = trimmed.isEmpty
                    ? (attachments.first.map { "[\($0.name)]" } ?? "")
                    : trimmed
                if !preview.isEmpty {
                    runPromptPreviews[runId] = String(preview.prefix(140))
                }
            }
            if let userMsg = res.userMessage {
                upsertMessageInMemory(userMsg)
                try? await cacheStore?.upsertMessage(userMsg)
            }
            if mode == .interrupt && wasBusy {
                showToast(t(.interruptedAndSentToast))
            }
        } catch {
            // Restore draft so user never loses text
            composerDrafts[threadId] = rawText
            pendingAttachments = attachments
            showToast(error.localizedDescription)
        }
    }

    public func sendQueuedRunImmediately(runId: String, threadId: String) async {
        guard let apiClient else { return }
        do {
            try await apiClient.promoteRun(id: runId)
            showToast(t(.promotedQueuedToast))
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func uploadAttachment(data: Data, filename: String, mimeType: String) async {
        guard let apiClient else { return }
        guard pendingAttachments.count < 5 else {
            showToast("Maximum 5 attachments per message")
            return
        }
        isUploadingAttachment = true
        defer { isUploadingAttachment = false }
        do {
            let att = try await apiClient.uploadBinary(data: data, filename: filename, mimeType: mimeType)
            pendingAttachments.append(att)
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func removePendingAttachment(id: String) {
        pendingAttachments.removeAll { $0.id == id }
    }

    public func markThreadRead(_ threadId: String) async {
        if let idx = entities.firstIndex(where: { $0.id == threadId }) {
            entities[idx].unread = 0
            notifyUnreadBadge()
        }
        guard let apiClient else { return }
        try? await apiClient.markRead(threadId: threadId)
    }

    public func cancelRun(_ runId: String) async {
        guard let apiClient else { return }
        do {
            try await apiClient.cancelRun(id: runId)
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func resolvePermission(
        id: String,
        optionId: String?,
        cancelled: Bool,
        remember: Bool = false,
        scope: String = "global"
    ) async {
        guard let apiClient else { return }
        pendingPermissions.removeValue(forKey: id)
        do {
            try await apiClient.resolvePermission(
                id: id,
                optionId: optionId,
                cancelled: cancelled,
                remember: remember,
                scope: scope
            )
            if remember && !cancelled {
                await refreshPermissionGrants()
            }
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func refreshPermissionGrants() async {
        guard let apiClient else {
            permissionGrants = []
            return
        }
        do {
            let grants = try await apiClient.fetchPermissionGrants()
            permissionGrants = grants
            permissionGrantsSupported = true
        } catch let apiErr as APIError {
            if case .httpError(let status, _, _) = apiErr, status == 404 {
                permissionGrantsSupported = false
                permissionGrants = []
            } else {
                showToast(apiErr.localizedDescription)
            }
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func deletePermissionGrant(id: String) async {
        guard let apiClient else { return }
        let previous = permissionGrants
        permissionGrants.removeAll { $0.id == id }
        do {
            try await apiClient.deletePermissionGrant(id: id)
            showToast(t(.permGrantRevokedToast))
        } catch {
            permissionGrants = previous
            showToast(error.localizedDescription)
        }
    }

    public func clearPermissionGrants() async {
        guard let apiClient else { return }
        let previous = permissionGrants
        permissionGrants = []
        do {
            try await apiClient.clearPermissionGrants()
            showToast(t(.permGrantsClearedToast))
        } catch {
            permissionGrants = previous
            showToast(error.localizedDescription)
        }
    }

    public func switchModel(for entityId: String, engine: EngineKind, model: String) async {
        await updateBot(id: entityId, patch: BotUpdatePatch(engine: engine, model: model))
    }

    public func createBot(_ req: BotCreateRequest) async throws {
        guard let apiClient else { return }
        let res = try await apiClient.createBot(req)
        if let created = res.resolvedEntity {
            upsertEntityInMemory(created)
            try? await cacheStore?.upsertEntity(created)
            selectThread(created.id)
        }
    }

    public func createGroup(_ req: GroupCreateRequest) async throws {
        guard let apiClient else { return }
        let res = try await apiClient.createGroup(req)
        if let created = res.resolvedEntity {
            upsertEntityInMemory(created)
            try? await cacheStore?.upsertEntity(created)
            selectThread(created.id)
        }
    }

    public func updateBot(id: String, patch: BotUpdatePatch) async {
        guard let apiClient else { return }
        do {
            let res = try await apiClient.updateBot(id: id, patch: patch)
            if let updated = res.resolvedEntity {
                upsertEntityInMemory(updated)
                try? await cacheStore?.upsertEntity(updated)
            }
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func fetchGrokImportPrompt(lang: String) async throws -> GrokImportPromptResponse {
        guard let apiClient else {
            throw APIError.httpError(status: 503, code: "offline", message: t(.grokImportOfflineHint))
        }
        return try await apiClient.fetchGrokImportPrompt(lang: lang)
    }

    public func previewGrokImport(rawText: String, filename: String? = nil) async throws -> GrokImportPreviewResponse {
        guard let apiClient else {
            throw APIError.httpError(status: 503, code: "offline", message: t(.grokImportOfflineHint))
        }
        return try await apiClient.previewGrokImport(
            rawText: rawText,
            filename: filename,
            lang: language.resolvedCode
        )
    }

    public func commitGrokImport(items: [GrokImportItem]) async throws -> GrokImportCommitResponse {
        guard let apiClient else {
            throw APIError.httpError(status: 503, code: "offline", message: t(.grokImportOfflineHint))
        }
        let res = try await apiClient.commitGrokImport(items: items)
        for entity in res.created + res.updated {
            upsertEntityInMemory(entity)
            try? await cacheStore?.upsertEntity(entity)
        }
        await refreshScheduledJobs()
        if let first = res.created.first ?? res.updated.first {
            selectThread(first.id)
        }
        showToast(
            t(
                .grokImportSuccessToast,
                vars: [
                    "created": "\(res.created.count)",
                    "updated": "\(res.updated.count)",
                ]
            )
        )
        return res
    }

    // MARK: - Scheduled Jobs (v0.5.0)

    public func refreshScheduledJobs() async {
        guard let apiClient else { return }
        async let jobsTask = try? apiClient.listScheduledJobs()
        async let runsTask = try? apiClient.listScheduledJobRuns(limit: 40)
        if let res = await jobsTask {
            scheduledJobs = res.jobs
            if let pending = res.pendingApprovals {
                scheduledJobApprovals = pending
            }
        }
        if let runsRes = await runsTask {
            scheduledJobRuns = runsRes.runs
        }
    }

    public func createScheduledJob(_ input: ScheduledJobInput) async throws -> ScheduledJob? {
        guard let apiClient else {
            throw APIError.httpError(status: 503, code: "offline", message: t(.modelsOfflineHint))
        }
        isMutatingJob = true
        defer { isMutatingJob = false }
        let res = try await apiClient.createScheduledJob(input)
        await refreshScheduledJobs()
        return res.job
    }

    public func updateScheduledJob(id: String, patch: ScheduledJobInput) async throws -> ScheduledJob? {
        guard let apiClient else {
            throw APIError.httpError(status: 503, code: "offline", message: t(.modelsOfflineHint))
        }
        isMutatingJob = true
        defer { isMutatingJob = false }
        let res = try await apiClient.updateScheduledJob(id: id, patch: patch)
        if let job = res.job {
            if let idx = scheduledJobs.firstIndex(where: { $0.id == job.id }) {
                scheduledJobs[idx] = job
            } else {
                scheduledJobs.insert(job, at: 0)
            }
        }
        return res.job
    }

    public func deleteScheduledJob(id: String) async {
        guard let apiClient else { return }
        isMutatingJob = true
        defer { isMutatingJob = false }
        do {
            _ = try await apiClient.deleteScheduledJob(id: id)
            scheduledJobs.removeAll { $0.id == id }
            scheduledJobRuns.removeAll { $0.jobId == id }
            scheduledJobApprovals.removeAll { $0.jobId == id }
            showToast(t(.jobsDeletedToast))
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func runScheduledJobNow(id: String) async {
        guard let apiClient else { return }
        do {
            _ = try await apiClient.runScheduledJobNow(id: id)
            showToast(t(.jobsRunStartedToast))
            await refreshScheduledJobs()
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func convertBotRoutinesToJobs(botId: String) async {
        guard let apiClient else { return }
        isMutatingJob = true
        defer { isMutatingJob = false }
        do {
            let res = try await apiClient.convertBotRoutines(botId: botId)
            await refreshScheduledJobs()
            let count = res.created?.count ?? 0
            showToast(t(.jobsConvertedToast, vars: ["count": "\(count)"]))
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func resolveScheduledJobApproval(id: String, approve: Bool) async {
        guard let apiClient else { return }
        do {
            _ = try await apiClient.resolveScheduledJobApproval(id: id, decision: approve ? "approve" : "reject")
            scheduledJobApprovals.removeAll { $0.id == id }
            showToast(approve ? t(.jobsApprovalApprovedToast) : t(.jobsApprovalRejectedToast))
            await refreshScheduledJobs()
        } catch {
            showToast(error.localizedDescription)
        }
    }

    @discardableResult
    public func uploadBotAvatar(id: String, dataUrl: String) async -> Bool {
        guard let apiClient else { return false }
        let fallbackName = entity(for: id)?.name ?? id
        do {
            let res = try await apiClient.uploadBotAvatar(id: id, dataUrl: dataUrl)
            if let updated = res.resolvedEntity {
                upsertEntityInMemory(updated)
                try? await cacheStore?.upsertEntity(updated)
                showToast(t(.avatarUpdatedToast, vars: ["name": updated.name]))
            } else {
                showToast(t(.avatarUpdatedToast, vars: ["name": fallbackName]))
            }
            return true
        } catch {
            showToast(t(.avatarUploadFailed, vars: ["msg": error.localizedDescription]))
            return false
        }
    }

    @discardableResult
    public func deleteBotAvatar(id: String) async -> Bool {
        guard let apiClient else { return false }
        let fallbackName = entity(for: id)?.name ?? id
        do {
            let res = try await apiClient.deleteBotAvatar(id: id)
            if let updated = res.resolvedEntity {
                upsertEntityInMemory(updated)
                try? await cacheStore?.upsertEntity(updated)
                showToast(t(.avatarResetToast, vars: ["name": updated.name]))
            } else {
                showToast(t(.avatarResetToast, vars: ["name": fallbackName]))
            }
            return true
        } catch {
            showToast(t(.avatarUploadFailed, vars: ["msg": error.localizedDescription]))
            return false
        }
    }

    public func resetBotSession(id: String) async {
        guard let apiClient else { return }
        do {
            let res = try await apiClient.resetBotSession(id: id)
            if let updated = res.resolvedEntity {
                upsertEntityInMemory(updated)
                try? await cacheStore?.upsertEntity(updated)
            }
            showToast(t(.resetSession))
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func clearThreadHistory(id: String) async {
        guard let apiClient else { return }
        do {
            try await apiClient.clearThread(threadId: id)
            messagesByThread[id] = []
            paginationByThread[id] = ThreadPaginationState()
            try? await cacheStore?.clearThread(id: id)
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public func deleteBot(id: String) async {
        guard let apiClient else { return }
        do {
            try await apiClient.deleteBot(id: id)
            entities.removeAll { $0.id == id }
            messagesByThread.removeValue(forKey: id)
            try? await cacheStore?.deleteEntity(id: id)
            if selectedThreadId == id {
                selectedThreadId = entities.first?.id
            }
            notifyUnreadBadge()
        } catch {
            showToast(error.localizedDescription)
        }
    }

    public var effectiveLocalToolsCatalog: LocalToolsCatalog {
        localToolsCatalog ?? LocalToolsCatalog.defaultFallback(webSearchAvailable: localWebSearchAvailable)
    }

    public func isLocalModelToolsUnsupported(storedModel: String) -> Bool {
        guard let keys = localToolsCatalog?.unsupportedModelKeys, !keys.isEmpty else { return false }
        let trimmed = storedModel.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }
        let parts = trimmed.components(separatedBy: "::")
        let provId = parts.count >= 2 ? parts[0] : nil
        let rawModel = parts.count >= 2 ? parts.dropFirst().joined(separator: "::") : trimmed
        let matchedProv = provId.flatMap { id in modelProviders.first(where: { $0.id == id }) }
            ?? modelProviders.first(where: { $0.id == "default" && $0.enabled })
            ?? modelProviders.first(where: { $0.enabled })
            ?? modelProviders.first
        let baseUrl = (matchedProv?.baseUrl ?? localSettings?.baseUrl ?? "http://127.0.0.1:8000")
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "/+$", with: "", options: .regularExpression)
        let fullKey = "\(baseUrl)::\(rawModel)"
        return keys.contains(fullKey) || keys.contains(where: { $0.hasSuffix("::\(rawModel)") })
    }

    public func groupedLocalModels() -> [(providerId: String, providerName: String, models: [LocalModelItem])] {
        var groups: [(providerId: String, providerName: String, models: [LocalModelItem])] = []
        var indexById: [String: Int] = [:]
        for item in localModels {
            let pid = item.providerId ?? "default"
            let pname = item.providerName
                ?? modelProviders.first(where: { $0.id == pid })?.name
                ?? t(.localOpenAIModels)
            if let idx = indexById[pid] {
                groups[idx].models.append(item)
            } else {
                indexById[pid] = groups.count
                groups.append((providerId: pid, providerName: pname, models: [item]))
            }
        }
        return groups
    }

    public func displayLabelForLocalModel(_ storedModel: String) -> String {
        let trimmed = storedModel.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return t(.localOpenAIModels) }
        if let sep = trimmed.range(of: "::") {
            let pid = String(trimmed[..<sep.lowerBound])
            let rawModel = String(trimmed[sep.upperBound...])
            if let provName = modelProviders.first(where: { $0.id == pid })?.name, !provName.isEmpty {
                return "\(provName) · \(rawModel)"
            }
            return rawModel
        }
        if modelProviders.count > 1,
           let matched = localModels.first(where: { $0.id == trimmed }),
           let pname = matched.providerName, !pname.isEmpty {
            return "\(pname) · \(matched.displayName)"
        }
        return trimmed
    }

    private func applyLocalLlmPayload(_ llm: LocalLlmPayload?) {
        guard let llm else { return }
        localLlmAvailable = llm.ok ?? false
        localModels = llm.models ?? []
        localLlmError = llm.ok == true ? nil : llm.error
        if let probes = llm.providers {
            var map: [String: ModelProviderProbeResult] = [:]
            for p in probes {
                map[p.providerId] = p
            }
            providerProbes = map
        }
    }

    public func refreshLocalModels() async {
        guard let apiClient else { return }
        if let payload = try? await apiClient.fetchLocalModels() {
            applyLocalLlmPayload(payload)
        }
    }

    public func refreshEngineSettings() async {
        guard let apiClient else { return }
        isRefreshingEngineSettings = true
        defer { isRefreshingEngineSettings = false }
        async let healthTask = try? apiClient.health(timeout: 5)
        async let providersTask = try? apiClient.fetchModelProviders()
        async let proxyTask = try? apiClient.fetchAcpProxySettings()

        let (health, provRes, proxy) = await (healthTask, providersTask, proxyTask)
        if let health {
            serverHealth = health
            if let avail = health.acpAvailable { acpAvailable = avail }
            if let hp = health.acpProxy { acpProxyState = hp }
            if let hs = health.localSettings { localSettings = hs }
        }
        if let provRes {
            modelProviders = provRes.providers
            if let presets = provRes.presets, !presets.isEmpty {
                providerPresets = presets
            }
            applyLocalLlmPayload(provRes.localLlm)
        } else if let locMod = try? await apiClient.fetchLocalModels() {
            applyLocalLlmPayload(locMod)
        }
        if let proxy {
            acpProxyState = proxy
        }
    }

    @discardableResult
    public func createModelProvider(
        name: String,
        preset: String,
        baseUrl: String,
        apiKey: String?,
        manualModels: [String] = []
    ) async -> ModelProviderMutationResponse? {
        guard let apiClient else { return nil }
        isMutatingProvider = true
        defer { isMutatingProvider = false }
        do {
            let res = try await apiClient.createModelProvider(
                name: name,
                preset: preset,
                baseUrl: baseUrl,
                apiKey: apiKey,
                manualModels: manualModels
            )
            if let list = res.providers { modelProviders = list }
            applyLocalLlmPayload(res.localLlm)
            if let probe = res.probe, probe.ok {
                showToast(t(.modelsLocalConnectedToast, vars: ["n": "\(probe.models.count)"]))
            }
            return res
        } catch {
            showToast(error.localizedDescription)
            return nil
        }
    }

    @discardableResult
    public func updateModelProvider(
        id: String,
        name: String,
        preset: String,
        baseUrl: String,
        apiKey: String?,
        clearApiKey: Bool = false,
        enabled: Bool = true,
        manualModels: [String] = []
    ) async -> ModelProviderMutationResponse? {
        guard let apiClient else { return nil }
        isMutatingProvider = true
        defer { isMutatingProvider = false }
        do {
            let res = try await apiClient.updateModelProvider(
                id: id,
                name: name,
                preset: preset,
                baseUrl: baseUrl,
                apiKey: apiKey,
                clearApiKey: clearApiKey,
                enabled: enabled,
                manualModels: manualModels
            )
            if let list = res.providers { modelProviders = list }
            applyLocalLlmPayload(res.localLlm)
            if let probe = res.probe, probe.ok {
                showToast(t(.modelsLocalConnectedToast, vars: ["n": "\(probe.models.count)"]))
            }
            return res
        } catch {
            showToast(error.localizedDescription)
            return nil
        }
    }

    @discardableResult
    public func deleteModelProvider(id: String) async -> Bool {
        guard let apiClient else { return false }
        isMutatingProvider = true
        defer { isMutatingProvider = false }
        do {
            let res = try await apiClient.deleteModelProvider(id: id)
            if let list = res.providers { modelProviders = list }
            applyLocalLlmPayload(res.localLlm)
            showToast(t(.modelsGroupDeletedToast))
            return true
        } catch {
            showToast(error.localizedDescription)
            return false
        }
    }

    @discardableResult
    public func saveLocalLlmSettings(
        preset: String,
        baseUrl: String,
        apiKey: String?,
        clearApiKey: Bool = false
    ) async -> Bool {
        guard let apiClient else { return false }
        isSavingLocalSettings = true
        localLlmError = nil
        defer { isSavingLocalSettings = false }
        do {
            let updated = try await apiClient.updateLocalSettings(
                preset: preset,
                baseUrl: baseUrl,
                apiKey: apiKey,
                clearApiKey: clearApiKey
            )
            localSettings = updated
            if let llm = updated.localLlm {
                localLlmAvailable = llm.ok ?? false
                localModels = llm.models ?? []
                localLlmError = llm.ok == true ? nil : (llm.error ?? t(.modelsEndpointUnreachable))
            }
            if localLlmAvailable {
                showToast(t(.modelsLocalConnectedToast, vars: ["n": "\(localModels.count)"]))
            }
            return localLlmAvailable
        } catch {
            localLlmError = error.localizedDescription
            showToast(error.localizedDescription)
            return false
        }
    }

    @discardableResult
    public func saveAcpProxySettings(mode: String, customUrl: String?) async -> Bool {
        guard let apiClient else { return false }
        isSavingAcpProxy = true
        acpProxyError = nil
        defer { isSavingAcpProxy = false }
        do {
            let updated = try await apiClient.updateAcpProxySettings(mode: mode, customUrl: customUrl)
            acpProxyState = updated
            if var h = serverHealth {
                h.acpProxy = updated
                serverHealth = h
            }
            showToast(t(.modelsProxySavedToast))
            return true
        } catch {
            acpProxyError = error.localizedDescription
            showToast(error.localizedDescription)
            return false
        }
    }

    // MARK: - Internal State Mutators

    @discardableResult
    private func upsertEntityInMemory(_ entity: Entity) -> Entity {
        var merged = entity
        if let idx = entities.firstIndex(where: { $0.id == entity.id }) {
            let existing = entities[idx]
            // Preserve valid contextUsage when receiving partial entity updates (e.g. markRead/pin)
            if merged.contextUsage == nil,
               merged.agyConversationId == existing.agyConversationId,
               merged.clearedSeq == existing.clearedSeq {
                merged.contextUsage = existing.contextUsage
            }
            entities[idx] = merged
        } else {
            entities.append(merged)
        }
        entities = Entity.sortRoster(entities)
        return merged
    }

    private func upsertMessageInMemory(_ msg: ChatMessage) {
        let tid = msg.threadId
        var list = messagesByThread[tid] ?? []
        if let idx = list.firstIndex(where: { $0.id == msg.id }) {
            list[idx] = msg
        } else {
            list.append(msg)
            list.sort { a, b in
                if a.seq != b.seq && a.seq > 0 && b.seq > 0 { return a.seq < b.seq }
                return a.createdAt < b.createdAt
            }
        }
        messagesByThread[tid] = list
    }

    private func restoreSelectedThread() {
        if let current = selectedThreadId, entities.contains(where: { $0.id == current }) {
            return
        }
        if let saved = defaults.string(forKey: DefaultsKeys.lastThreadId),
           entities.contains(where: { $0.id == saved }) {
            selectedThreadId = saved
            return
        }
        selectedThreadId = entities.first(where: { $0.id == "chief" })?.id ?? entities.first?.id
    }

    private func applyIncomingRunStatus(_ run: ActiveRun) {
        if run.isTerminal {
            pendingRunUpdates.removeValue(forKey: run.runId)
            lastRunCommitAt.removeValue(forKey: run.runId)
            runPromptPreviews.removeValue(forKey: run.runId)
            if activeRuns.removeValue(forKey: run.runId) != nil {
                syncRunningThreadIndex()
            }
            return
        }

        let existing = activeRuns[run.runId]
        if existing == run {
            return
        }

        let now = Date()
        let isSignificantTransition =
            existing == nil
            || existing?.status != run.status
            || existing?.botId != run.botId
            || existing?.toolCalls.count != run.toolCalls.count
        let lastCommit = lastRunCommitAt[run.runId] ?? .distantPast
        let minInterval: TimeInterval = 0.20

        if isSignificantTransition || now.timeIntervalSince(lastCommit) >= minInterval {
            pendingRunUpdates.removeValue(forKey: run.runId)
            lastRunCommitAt[run.runId] = now
            activeRuns[run.runId] = run
            syncRunningThreadIndex()
        } else {
            pendingRunUpdates[run.runId] = run
            scheduleRunStatusFlush()
        }
    }

    private func scheduleRunStatusFlush() {
        guard runFlushTask == nil else { return }
        runFlushTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 200_000_000)
            guard let self, !Task.isCancelled else { return }
            self.runFlushTask = nil
            guard !self.pendingRunUpdates.isEmpty else { return }
            let now = Date()
            var changed = false
            for (runId, buffered) in self.pendingRunUpdates {
                if self.activeRuns[runId] != buffered {
                    self.activeRuns[runId] = buffered
                    self.lastRunCommitAt[runId] = now
                    changed = true
                }
            }
            self.pendingRunUpdates.removeAll()
            if changed {
                self.syncRunningThreadIndex()
            }
        }
    }

    private func syncRunningThreadIndex() {
        var nextThreads = Set<String>()
        var nextByThread: [String: String] = [:]
        let sortedActive = activeRuns.values
            .filter { !$0.isTerminal }
            .sorted { ($0.startedAt ?? 0) < ($1.startedAt ?? 0) }
        for run in sortedActive {
            nextThreads.insert(run.threadId)
            if nextByThread[run.threadId] == nil {
                nextByThread[run.threadId] = run.runId
            }
        }
        if runningThreadIds != nextThreads {
            runningThreadIds = nextThreads
        }
        if activeRunIdByThread != nextByThread {
            activeRunIdByThread = nextByThread
        }
        if runningCount != sortedActive.count {
            runningCount = sortedActive.count
        }
    }

    private func notifyUnreadBadge() {
        onUnreadChanged?(dockBadgeEnabled ? totalUnreadCount : 0)
    }

    private func isLoopbackURL(_ url: URL) -> Bool {
        let host = (url.host ?? "").lowercased()
        return host == "127.0.0.1" || host == "localhost" || host == "::1"
    }

    private func upsertProfile(_ profile: ServerProfile) {
        if let idx = profiles.firstIndex(where: { $0.baseURL == profile.baseURL }) {
            let oldId = profiles[idx].id
            if oldId != profile.id {
                secretStore.deleteToken(for: oldId)
            }
            profiles[idx] = profile
        } else {
            profiles.append(profile)
        }
        activeProfileId = profile.id
        saveProfiles()
    }

    private func markProfileConnected() {
        guard let id = activeProfileId, let idx = profiles.firstIndex(where: { $0.id == id }) else { return }
        profiles[idx].lastConnectedAt = Date()
        saveProfiles()
    }

    private func loadPreferences() {
        if let data = defaults.data(forKey: DefaultsKeys.profiles),
           let decoded = try? JSONDecoder().decode([ServerProfile].self, from: data) {
            profiles = decoded
        }
        activeProfileId = defaults.string(forKey: DefaultsKeys.activeProfileId)
        if let rawApp = defaults.string(forKey: DefaultsKeys.appearance),
           let val = AppAppearance(rawValue: rawApp) {
            appearance = val
        }
        if let rawFont = defaults.string(forKey: DefaultsKeys.fontSize),
           let val = FontSizeLevel(rawValue: rawFont) {
            fontSize = val
        }
        if let rawLang = defaults.string(forKey: DefaultsKeys.language),
           let val = AppLanguage(rawValue: rawLang) {
            language = val
        }
        if let rawSpeech = defaults.string(forKey: DefaultsKeys.speechLocale),
           let val = SpeechLocale(rawValue: rawSpeech) {
            speechLocale = val
        }
        if let rawHot = defaults.string(forKey: DefaultsKeys.hotkey),
           let val = HotkeyPreset(rawValue: rawHot) {
            hotkeyPreset = val
        }
        if defaults.object(forKey: DefaultsKeys.notifEnabled) != nil {
            notificationsEnabled = defaults.bool(forKey: DefaultsKeys.notifEnabled)
        }
        if defaults.object(forKey: DefaultsKeys.notifSound) != nil {
            notificationSoundEnabled = defaults.bool(forKey: DefaultsKeys.notifSound)
        }
        if defaults.object(forKey: DefaultsKeys.dockBadge) != nil {
            dockBadgeEnabled = defaults.bool(forKey: DefaultsKeys.dockBadge)
        }
    }

    private func saveProfiles() {
        if let data = try? JSONEncoder().encode(profiles) {
            defaults.set(data, forKey: DefaultsKeys.profiles)
        }
        defaults.set(activeProfileId, forKey: DefaultsKeys.activeProfileId)
    }

    private func savePreferences() {
        defaults.set(appearance.rawValue, forKey: DefaultsKeys.appearance)
        defaults.set(fontSize.rawValue, forKey: DefaultsKeys.fontSize)
        defaults.set(language.rawValue, forKey: DefaultsKeys.language)
        defaults.set(speechLocale.rawValue, forKey: DefaultsKeys.speechLocale)
        defaults.set(hotkeyPreset.rawValue, forKey: DefaultsKeys.hotkey)
        defaults.set(notificationsEnabled, forKey: DefaultsKeys.notifEnabled)
        defaults.set(notificationSoundEnabled, forKey: DefaultsKeys.notifSound)
        defaults.set(dockBadgeEnabled, forKey: DefaultsKeys.dockBadge)
    }
}
