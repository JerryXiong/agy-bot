import Foundation

public enum AppLanguage: String, Codable, CaseIterable, Sendable {
    case system
    case en
    case zh

    public var resolvedCode: String {
        switch self {
        case .en: return "en"
        case .zh: return "zh"
        case .system:
            let preferred = Locale.preferredLanguages.first?.lowercased() ?? "en"
            return preferred.hasPrefix("zh") ? "zh" : "en"
        }
    }
}

public enum SpeechLocale: String, Codable, CaseIterable, Sendable, Identifiable {
    case auto
    case zhCN = "zh-CN"
    case enUS = "en-US"
    case zhHK = "zh-HK"
    case zhTW = "zh-TW"
    case jaJP = "ja-JP"

    public var id: String { rawValue }

    public func resolvedLocaleIdentifier(
        uiLanguage: AppLanguage,
        preferredLanguages: [String] = Locale.preferredLanguages
    ) -> String {
        switch self {
        case .auto:
            if uiLanguage.resolvedCode == "zh" {
                return "zh-CN"
            }
            if preferredLanguages.contains(where: { $0.lowercased().hasPrefix("zh") }) {
                return "zh-CN"
            }
            return "en-US"
        case .zhCN, .enUS, .zhHK, .zhTW, .jaJP:
            return rawValue
        }
    }

    public func shortBadge(
        uiLanguage: AppLanguage,
        preferredLanguages: [String] = Locale.preferredLanguages
    ) -> String {
        switch resolvedLocaleIdentifier(uiLanguage: uiLanguage, preferredLanguages: preferredLanguages) {
        case "zh-CN": return "中"
        case "zh-HK": return "粵"
        case "zh-TW": return "繁"
        case "ja-JP": return "日"
        default: return "EN"
        }
    }

    public var nativeDisplayName: String {
        switch self {
        case .auto: return "Auto"
        case .zhCN: return "简体中文 (zh-CN)"
        case .enUS: return "English (en-US)"
        case .zhHK: return "粵語 (zh-HK)"
        case .zhTW: return "繁體中文 (zh-TW)"
        case .jaJP: return "日本語 (ja-JP)"
        }
    }
}

public enum AppAppearance: String, Codable, CaseIterable, Sendable {
    case system
    case light
    case dark
}

public enum FontSizeLevel: String, Codable, CaseIterable, Sendable {
    case compact
    case standard
    case comfortable
    case large

    public var bodySize: Double {
        switch self {
        case .compact: return 12.5
        case .standard: return 13.5
        case .comfortable: return 15.0
        case .large: return 16.5
        }
    }

    public var codeSize: Double {
        switch self {
        case .compact: return 11.2
        case .standard: return 12.2
        case .comfortable: return 13.2
        case .large: return 14.4
        }
    }

    public var scaleFactor: Double {
        bodySize / 13.5
    }

    public func stepped(by delta: Int) -> FontSizeLevel {
        let all = Self.allCases
        guard let idx = all.firstIndex(of: self) else { return self }
        let next = max(0, min(all.count - 1, idx + delta))
        return all[next]
    }
}

public enum HotkeyPreset: String, Codable, CaseIterable, Sendable {
    case optionSpace
    case commandShiftA
    case disabled
}

public enum L10nKey: String, CaseIterable, Sendable {
    case appName
    case statusLive
    case statusConnecting
    case statusReconnecting
    case statusOffline
    case statusAuthRequired
    case searchPlaceholder
    case newBotOrGroup
    case settings
    case inspector
    case close
    case cancel
    case save
    case delete
    case confirm
    case copy
    case copied
    case stop
    case send
    case attachFiles
    case loadOlderMessages
    case loadingOlder
    case noMessagesYet
    case composerChiefPlaceholder
    case composerGroupPlaceholder
    case composerBotPlaceholder
    case quickSwitchModel
    case acpCloudModels
    case localOpenAIModels
    case noLocalModels
    case thinkingTitle
    case thinkingLive
    case toolRunning
    case stepsCount
    case permissionTitle
    case permissionDetails
    case permissionApprove
    case permissionAlwaysAllow
    case permissionWillRemember
    case permissionReject
    case settingsAutoGrants
    case permGrantsEmpty
    case permGrantsUnsupported
    case permGrantsClearAll
    case permGrantRevoke
    case permGrantHits
    case permGrantScopeGlobal
    case permGrantScopeThread
    case permGrantRevokedToast
    case permGrantsClearedToast
    case createTitle
    case createTabBot
    case createTabGroup
    case fieldName
    case fieldRole
    case fieldTone
    case fieldEngine
    case fieldModel
    case fieldKeywords
    case fieldSandbox
    case fieldDescription
    case fieldMembers
    case engineAcp
    case engineLocal
    case localModelLimitShort
    case localModelLimitHint
    case inspectorActiveTools
    case toolsAcpManaged
    case toolsCountBadge
    case toolsChatOnlyBadge
    case toolsAcpBadge
    case toolsApprovalCaption
    case toolsSandboxLockedHint
    case toolsModelUnsupportedWarn
    case createBotBtn
    case createGroupBtn
    case inspectorProfile
    case inspectorSession
    case inspectorHistory
    case inspectorDanger
    case sessionUnbound
    case resetSession
    case clearHistory
    case deleteEntity
    case pinToTop
    case unpin
    case serverProfiles
    case addServer
    case switchServer
    case connectLocalTitle
    case connectTitle
    case connectSubtitle
    case connectTabUri
    case connectTabCode
    case connectTabToken
    case connectTabLocal
    case fieldPairingUri
    case fieldServerUrl
    case fieldPairingCode
    case fieldDeviceName
    case fieldAccessToken
    case fieldProfileName
    case pairAndConnect
    case connectNow
    case probingLocal
    case authRevokedNotice
    case menuOpenChief
    case menuRunningCount
    case menuUnreadCount
    case menuQuit
    case settingsConnections
    case settingsAppearance
    case settingsShortcuts
    case settingsNotifications
    case settingsCache
    case appearanceLabel
    case appearanceSystem
    case appearanceLight
    case appearanceDark
    case languageLabel
    case languageSystem
    case hotkeyLabel
    case hotkeyOptionSpace
    case hotkeyCmdShiftA
    case hotkeyDisabled
    case hotkeyHint
    case notifEnable
    case notifSound
    case notifDockBadge
    case clearLocalCache
    case cacheCleared
    case rosterThinking
    case rosterTool
    case rosterReplying
    case rosterPermWaiting
    case dropFilesHint
    case imagePreviewTitle
    case revealInFinder
    case copyPath
    case fontSizeLabel
    case fontSizeCompact
    case fontSizeStandard
    case fontSizeComfortable
    case fontSizeLarge
    case toggleThemeTooltip
    case fontSizeTooltip
    case slashCommandsHint
    case cmdNewSessionTitle
    case cmdNewSessionDesc
    case cmdResetTitle
    case cmdResetDesc
    case cmdStopTitle
    case cmdStopDesc
    case newSessionStartedToast
    case threadClearedToast
    case runStoppedToast
    case noActiveRunToast
    case queueMessage
    case sendImmediately
    case queueMessageTooltip
    case sendImmediatelyTooltip
    case queuedMessagesHeader
    case removeQueuedTooltip
    case interruptedAndSentToast
    case promotedQueuedToast
    case acpConnected
    case acpStandby
    case acpProxyIssue
    case acpUnavailable
    case acpDiagTitle
    case acpDiagProcess
    case acpDiagSessions
    case acpDiagProxy
    case acpDiagBinary
    case acpDiagSidecarMode
    case acpDiagRemoteHost
    case acpModeManaged
    case acpModePlugin
    case acpModeRemote
    case acpRefreshStatus
    case acpRestartSidecar
    case sessionsHistory
    case newSessionAction
    case activeSessionBadge
    case untitledSession
    case noArchivedSessions
    case sessionSwitchedToast
    case sessionDeletedToast
    case contextUsageTitle
    case contextUsedLabel
    case contextWindowLabel
    case contextCacheLabel
    case contextSessionIdLabel
    case contextStartNewBtn
    case startingManagedSidecar
    case contextEstimatedTag
    case engineBadgeBuiltIn
    case engineBadgePlugin
    case engineBadgeRemote
    case legacyPluginBanner
    case incompatibleHostError
    case recheckPluginBtn
    case voiceInputTooltip
    case voiceListeningHint
    case voiceStopTooltip
    case voicePermissionDenied
    case voiceNoMicrophoneDevice
    case settingsPairing
    case settingsModels
    case settingsServers
    case settingsGeneral
    case settingsAbout
    case openWebConsole
    case fontSizePreviewText
    case fontSizeShortcutHint
    case pairingPairAnotherDevice
    case pairingHostTitle
    case pairingHostSubtitle
    case pairingTailscaleReady
    case pairingLoopbackOnly
    case pairingTailscaleCommandHint
    case pairingEndpointLabel
    case pairingDeviceLabel
    case pairingDevicePlaceholder
    case pairingGenerateBtn
    case pairingRegenerateBtn
    case pairingCopyCode
    case pairingCopyUri
    case pairingExpiresIn
    case pairingExpired
    case pairingDevicesTitle
    case pairingNoDevices
    case pairingRevokeBtn
    case pairingRevokedToast
    case pairingNewDeviceToast
    case pairingRemoteOnlyHint
    case pairingNotConnectedHint
    case pairingLocalhostWarning
    case aboutSubtitle
    case aboutAppVersion
    case aboutBuildTime
    case aboutEngineVersion
    case aboutEngineMode
    case aboutProtocolVersion
    case aboutAcpCli
    case aboutArchitecture
    case aboutCopyDiagnostics
    case aboutDiagnosticsCopied
    case modelsAcpTitle
    case modelsAcpSubtitle
    case modelsAcpConnected
    case modelsAcpReady
    case modelsAcpUnavailable
    case modelsAcpModelsCount
    case modelsProxyModeLabel
    case modelsProxyAuto
    case modelsProxyDirect
    case modelsProxyCustom
    case modelsProxyUrlLabel
    case modelsProxySaveBtn
    case modelsProxySavedToast
    case modelsOpenAiTitle
    case modelsOpenAiSubtitle
    case modelsOpenAiConnected
    case modelsOpenAiDisconnected
    case modelsPresetLabel
    case modelsBaseUrlLabel
    case modelsBaseUrlPlaceholder
    case modelsApiKeyLabel
    case modelsApiKeyPlaceholder
    case modelsApiKeySavedBadge
    case modelsClearApiKey
    case modelsSaveAndTestBtn
    case modelsDiscoveredTitle
    case modelsEndpointUnreachable
    case modelsLocalConnectedToast
    case modelsOfflineHint
    case modelsGroupsTitle
    case modelsAddGroupBtn
    case modelsGroupNameLabel
    case modelsGroupNamePlaceholder
    case modelsManualModelsLabel
    case modelsManualModelsPlaceholder
    case modelsGroupDeletedToast
    case modelsEditGroupTitle
    case modelsNewGroupTitle
    case modelsSelectModelPlaceholder
    case modelsCustomModelIdToggle
    case modelsConfigureGroupsBtn
    case acpDiagEndpoint
    case settingsVoiceInput
    case voiceLocaleLabel
    case voiceLocaleAuto
    case voiceLocaleHint
    case voiceLocaleSwitchTooltip
    case voiceLocaleUnavailable
    case acpDiscoveredModels
    case iosScanQrTitle
    case iosScanQrHint
    case iosScanQrCameraDenied
    case iosManualConnectToggle
    case iosConfirmPairBtn
    case iosQuickSwitchModel
    case iosReadOnlyContext
    case iosManageOnMacHint
    case iosModelsEmptyHint
    case iosAttachCamera
    case iosAttachPhotos
    case iosAttachFiles
    case iosVoiceListening
    case iosVoiceTapToStop
    case iosVoiceNoMic
    case iosSessionsSection
    case iosNoHostTitle
    case iosNoHostSubtitle
    case iosReconnectNow
    case iosDeleteSessionConfirm
    case iosDeleteSessionBtn
    case iosCopiedToast
    case iosEmptyGreeting
    case iosStarterChip1
    case iosStarterChip2
    case iosStarterChip3
    case iosJumpToBottom
    case iosInterruptSend
    case iosPairAnotherMac
    case iosAppInfoSection
    case avatarUploadBtn
    case avatarResetBtn
    case avatarUploading
    case avatarUpdatedToast
    case avatarResetToast
    case avatarUploadFailed
    case avatarInvalidType
    case avatarTooLarge
    case settingsImport
    case fieldInstructions
    case fieldMemory
    case inspectorPausedRoutines
    case inspectorPausedRoutinesHint
    case inspectorPausedBadge
    case grokImportTitle
    case grokImportSubtitle
    case grokImportStep1
    case grokImportStep2
    case grokImportPromptHeading
    case grokImportPromptHint
    case grokImportCopyPrompt
    case grokImportPromptCopied
    case grokImportPromptLangZh
    case grokImportPromptLangEn
    case grokImportInputLabel
    case grokImportInputPlaceholder
    case grokImportChooseFile
    case grokImportFileLoaded
    case grokImportParsePreview
    case grokImportParsing
    case grokImportBack
    case grokImportCommit
    case grokImportCommitting
    case grokImportFormatBadge
    case grokImportRedactedBadge
    case grokImportRoutinesBadge
    case grokImportConflictExists
    case grokImportConflictChief
    case grokImportConflictCopy
    case grokImportConflictOverwrite
    case grokImportConflictSkip
    case grokImportSandboxLabel
    case grokImportDetailsToggle
    case grokImportEmptyInputError
    case grokImportNoSelectionError
    case grokImportSuccessToast
    case grokImportOfflineHint
    case grokImportHostUpgradeHint
    case settingsJobs
    case jobsTitle
    case jobsSubtitle
    case jobsNewBtn
    case jobsEmptyHint
    case jobsPendingApprovals
    case jobsApproveBtn
    case jobsRejectBtn
    case jobsRunNowBtn
    case jobsEditBtn
    case jobsHistoryTitle
    case jobsHistoryEmpty
    case jobsSourceGrok
    case jobsStatusRunning
    case jobsStatusSucceeded
    case jobsStatusSilent
    case jobsStatusFailed
    case jobsStatusWaitingApproval
    case jobsFieldTitle
    case jobsFieldBot
    case jobsFieldTarget
    case jobsFieldPrompt
    case jobsFieldScheduleKind
    case jobsFieldScheduleExpr
    case jobsKindDaily
    case jobsKindWeekly
    case jobsKindInterval
    case jobsKindCron
    case jobsSilentToggle
    case jobsEscalateToggle
    case jobsMissedPolicyLabel
    case jobsMissedSkip
    case jobsMissedCoalesce
    case jobsTimeoutMinutes
    case jobsConvertRoutinesBtn
    case jobsManageJobsBtn
    case jobsDeletedToast
    case jobsRunStartedToast
    case jobsConvertedToast
    case jobsApprovalApprovedToast
    case jobsApprovalRejectedToast
}

public enum L10n {
    public static let en: [L10nKey: String] = [
        .appName: "Agy Bot",
        .statusLive: "Live",
        .statusConnecting: "Connecting...",
        .statusReconnecting: "Reconnecting...",
        .statusOffline: "Offline",
        .statusAuthRequired: "Pairing Needed",
        .searchPlaceholder: "Search Chief, bots, groups...",
        .newBotOrGroup: "New Bot or Group",
        .settings: "Settings",
        .inspector: "Inspector",
        .close: "Close",
        .cancel: "Cancel",
        .save: "Save",
        .delete: "Delete",
        .confirm: "Confirm",
        .copy: "Copy",
        .copied: "Copied",
        .stop: "Stop",
        .send: "Send",
        .attachFiles: "Attach files or images",
        .loadOlderMessages: "Load older messages",
        .loadingOlder: "Loading older...",
        .noMessagesYet: "Start a conversation with {name}.",
        .composerChiefPlaceholder: "Message Chief or delegate a task...",
        .composerGroupPlaceholder: "Message {name} (type @ to mention a bot)...",
        .composerBotPlaceholder: "Message {name}...",
        .quickSwitchModel: "Switch Model",
        .acpCloudModels: "Official Antigravity ACP",
        .localOpenAIModels: "Local OpenAI-Compatible",
        .noLocalModels: "No local models detected",
        .thinkingTitle: "Reasoning & Tool Calls",
        .thinkingLive: "Thinking...",
        .toolRunning: "Running tools...",
        .stepsCount: "{n} tools",
        .permissionTitle: "Tool Permission Required",
        .permissionDetails: "Parameters",
        .permissionApprove: "Allow",
        .permissionAlwaysAllow: "Always Allow {tool}",
        .permissionWillRemember: "Will remember: {tool}",
        .permissionReject: "Reject",
        .settingsAutoGrants: "Auto-Approved Tools",
        .permGrantsEmpty: "No tools have been set to Always Allow yet.",
        .permGrantsUnsupported: "Connected Sidecar version does not support persistent tool grants.",
        .permGrantsClearAll: "Clear All Grants",
        .permGrantRevoke: "Revoke",
        .permGrantHits: "{n} auto-approved",
        .permGrantScopeGlobal: "Global",
        .permGrantScopeThread: "Thread",
        .permGrantRevokedToast: "Tool auto-grant revoked",
        .permGrantsClearedToast: "All tool auto-grants cleared",
        .createTitle: "Create Bot or Group",
        .createTabBot: "Specialist Bot",
        .createTabGroup: "Group Chat",
        .fieldName: "Name",
        .fieldRole: "Role / Domain",
        .fieldTone: "Persona & Guidelines",
        .fieldEngine: "Execution Engine",
        .fieldModel: "Model",
        .fieldKeywords: "Routing Keywords",
        .fieldSandbox: "Sandbox Isolation",
        .fieldDescription: "Description",
        .fieldMembers: "Members",
        .engineAcp: "Official ACP (Cloud)",
        .engineLocal: "Local OpenAI API",
        .localModelLimitShort: "Local models vary in reasoning & tool-calling stability and may loop or truncate on complex tasks. Workspace tools follow Sandbox & approval rules.",
        .localModelLimitHint: "Local Model Note: Reasoning depth, context size, and tool-calling reliability depend on the local model and endpoint settings. Complex multi-step tasks may loop or hit token limits; ACP cloud models are recommended for heavy engineering work.",
        .inspectorActiveTools: "Available Tools",
        .toolsAcpManaged: "Managed by Official ACP (Workspace, Terminal, Skills, MCP)",
        .toolsCountBadge: "{n} active",
        .toolsChatOnlyBadge: "Chat only",
        .toolsAcpBadge: "ACP",
        .toolsApprovalCaption: "Orange tools require approval before modifying files or running commands.",
        .toolsSandboxLockedHint: "Sandbox ON: write_file, edit_file, and run_command are disabled.",
        .toolsModelUnsupportedWarn: "This model rejected tool schemas (HTTP 400) and automatically fell back to chat-only mode.",
        .createBotBtn: "Create Specialist",
        .createGroupBtn: "Create Group",
        .inspectorProfile: "Profile & Routing",
        .inspectorSession: "ACP Session",
        .inspectorHistory: "Conversation History",
        .inspectorDanger: "Danger Zone",
        .sessionUnbound: "Not bound yet",
        .resetSession: "Reset Session",
        .clearHistory: "Clear History",
        .deleteEntity: "Delete",
        .pinToTop: "Pin to Top",
        .unpin: "Unpin",
        .serverProfiles: "Servers",
        .addServer: "Add / Pair Server...",
        .switchServer: "Switch Server",
        .connectLocalTitle: "Local Host (127.0.0.1:8790)",
        .connectTitle: "Connect to Agy Bot Host",
        .connectSubtitle: "Auto-detects localhost:8790 on your Mac, or pair remotely over Tailscale HTTPS.",
        .connectTabUri: "Pairing URI",
        .connectTabCode: "Pairing Code",
        .connectTabToken: "Token",
        .connectTabLocal: "Localhost",
        .fieldPairingUri: "Paste agybot://pair URI",
        .fieldServerUrl: "Server URL",
        .fieldPairingCode: "12-Character Pairing Code",
        .fieldDeviceName: "This Mac Name",
        .fieldAccessToken: "Access Token (agy_tok_...)",
        .fieldProfileName: "Display Name",
        .pairAndConnect: "Pair & Connect",
        .connectNow: "Connect",
        .probingLocal: "Checking local Agy Bot sidecar...",
        .authRevokedNotice: "Device token was revoked or remote host requires pairing.",
        .menuOpenChief: "Open Agy Bot",
        .menuRunningCount: "{n} running",
        .menuUnreadCount: "{n} unread",
        .menuQuit: "Quit Agy Bot",
        .settingsConnections: "Connections",
        .settingsAppearance: "Appearance",
        .settingsShortcuts: "Shortcuts",
        .settingsNotifications: "Notifications",
        .settingsCache: "Cache",
        .appearanceLabel: "Theme",
        .appearanceSystem: "System",
        .appearanceLight: "Light",
        .appearanceDark: "Dark",
        .languageLabel: "Language",
        .languageSystem: "Follow System",
        .hotkeyLabel: "Global Summon Shortcut",
        .hotkeyOptionSpace: "Option + Space (⌥Space)",
        .hotkeyCmdShiftA: "Command + Shift + A (⌘⇧A)",
        .hotkeyDisabled: "Disabled",
        .hotkeyHint: "Works system-wide without requiring Accessibility permissions.",
        .notifEnable: "Enable native macOS notifications",
        .notifSound: "Play notification sound",
        .notifDockBadge: "Show unread count on Dock icon",
        .clearLocalCache: "Clear Local SQLite Cache",
        .cacheCleared: "Local cache cleared",
        .rosterThinking: "Thinking...",
        .rosterTool: "Running tools...",
        .rosterReplying: "Replying...",
        .rosterPermWaiting: "Approval needed",
        .dropFilesHint: "Drop images or files to attach",
        .imagePreviewTitle: "Image Preview",
        .revealInFinder: "Reveal in Finder",
        .copyPath: "Copy Path",
        .fontSizeLabel: "Font Size",
        .fontSizeCompact: "Small",
        .fontSizeStandard: "Default",
        .fontSizeComfortable: "Large",
        .fontSizeLarge: "XL",
        .toggleThemeTooltip: "Toggle Light / Dark theme",
        .fontSizeTooltip: "Adjust reading font size",
        .slashCommandsHint: "Slash Commands",
        .cmdNewSessionTitle: "New Session",
        .cmdNewSessionDesc: "Archive current chat into history and open a clean new ACP session",
        .cmdResetTitle: "Reset & Clear History",
        .cmdResetDesc: "Clear messages in this thread and reset ACP session",
        .cmdStopTitle: "Stop Generation",
        .cmdStopDesc: "Cancel the currently running agent turn",
        .newSessionStartedToast: "Archived previous session — started fresh canvas",
        .threadClearedToast: "Cleared history and reset session",
        .runStoppedToast: "Requested stop for active run",
        .noActiveRunToast: "No active run in this thread",
        .queueMessage: "Queue",
        .sendImmediately: "Send Now",
        .queueMessageTooltip: "Queue behind current turn (Enter)",
        .sendImmediatelyTooltip: "Interrupt current turn and send now (⌘↩)",
        .queuedMessagesHeader: "Queued Messages ({n})",
        .removeQueuedTooltip: "Cancel queued message",
        .interruptedAndSentToast: "Interrupted current run — sending now",
        .promotedQueuedToast: "Interrupted current run — running queued message",
        .acpConnected: "ACP · Connected",
        .acpStandby: "ACP · Ready",
        .acpProxyIssue: "ACP · Proxy Unreachable",
        .acpUnavailable: "ACP · Unavailable",
        .acpDiagTitle: "ACP Engine Diagnostics",
        .acpDiagProcess: "ACP Worker",
        .acpDiagSessions: "Loaded Sessions",
        .acpDiagProxy: "Upstream Proxy",
        .acpDiagBinary: "CLI Binary",
        .acpDiagSidecarMode: "Host Mode",
        .acpDiagRemoteHost: "Remote Host",
        .acpModeManaged: "Built-in",
        .acpModePlugin: "Plugin",
        .acpModeRemote: "Remote",
        .acpRefreshStatus: "Refresh",
        .acpRestartSidecar: "Restart Sidecar",
        .sessionsHistory: "Session History",
        .newSessionAction: "New Session",
        .activeSessionBadge: "Active",
        .untitledSession: "Untitled Session",
        .noArchivedSessions: "No previous sessions yet.",
        .sessionSwitchedToast: "Switched to session",
        .sessionDeletedToast: "Deleted archived session",
        .contextUsageTitle: "Context Window",
        .contextUsedLabel: "Context Used",
        .contextWindowLabel: "Window Limit",
        .contextCacheLabel: "Prompt Cache",
        .contextSessionIdLabel: "ACP Session",
        .contextStartNewBtn: "Start New Session (/new)",
        .startingManagedSidecar: "Starting built-in Agy Bot engine...",
        .contextEstimatedTag: "Est.",
        .engineBadgeBuiltIn: "Mac Built-in",
        .engineBadgePlugin: "Agy Plugin",
        .engineBadgeRemote: "Remote",
        .legacyPluginBanner: "Legacy Agy plugin (v{ver}) occupies :8790 — data migrated to ~/.agy-bot/data on Built-in Engine (:{port}). Upgrade or uninstall old plugin, then click Re-check :8790.",
        .incompatibleHostError: "Host runs legacy v{ver} (incompatible protocol). Please upgrade Agy Bot plugin to v0.3.2+.",
        .recheckPluginBtn: "Re-check :8790",
        .voiceInputTooltip: "Voice input (Apple Speech)",
        .voiceListeningHint: "Listening...",
        .voiceStopTooltip: "Stop voice input",
        .voicePermissionDenied: "Allow Microphone & Speech Recognition in System Settings -> Privacy & Security.",
        .voiceNoMicrophoneDevice: "No microphone input detected. Connect a mic, headset, or iPhone Continuity Microphone.",
        .settingsPairing: "Pairing",
        .settingsModels: "Models",
        .settingsServers: "Servers",
        .settingsGeneral: "General",
        .settingsAbout: "About",
        .openWebConsole: "Open Web Console",
        .fontSizePreviewText: "The quick brown fox jumps over the lazy dog. 敏捷的AI助手团队实时协作。",
        .fontSizeShortcutHint: "Shortcuts: ⌘- smaller · ⌘+ larger · ⌘0 reset",
        .pairingPairAnotherDevice: "Pair Another Device...",
        .pairingHostTitle: "Pair Remote Devices",
        .pairingHostSubtitle: "Generate a one-time pairing code or QR code so another Mac or mobile device can securely connect to this host.",
        .pairingTailscaleReady: "Tailscale HTTPS Ready",
        .pairingLoopbackOnly: "Localhost Only (Tailscale Serve Not Detected)",
        .pairingTailscaleCommandHint: "Run once on this Mac to expose HTTPS inside your Tailnet:",
        .pairingEndpointLabel: "Host Address",
        .pairingDeviceLabel: "Device Label (Optional)",
        .pairingDevicePlaceholder: "e.g. MacBook Pro, iPhone",
        .pairingGenerateBtn: "Generate Pairing Code",
        .pairingRegenerateBtn: "Regenerate",
        .pairingCopyCode: "Copy Code",
        .pairingCopyUri: "Copy Pairing URI",
        .pairingExpiresIn: "Expires in {time}",
        .pairingExpired: "Expired — regenerate to pair",
        .pairingDevicesTitle: "Paired Devices",
        .pairingNoDevices: "No remote devices paired yet.",
        .pairingRevokeBtn: "Revoke",
        .pairingRevokedToast: "Device access revoked",
        .pairingNewDeviceToast: "Paired device: {name}",
        .pairingRemoteOnlyHint: "You are currently connected to a remote host ({name}). For security, generating pairing codes is only allowed on the host Mac itself.",
        .pairingNotConnectedHint: "Start or connect to the local Agy Bot engine first to generate pairing codes.",
        .pairingLocalhostWarning: "Using http://127.0.0.1 only works on this Mac. Configure Tailscale Serve or enter a reachable HTTPS URL for remote devices.",
        .aboutSubtitle: "Native macOS Multi-Agent IM Workbench",
        .aboutAppVersion: "macOS Client",
        .aboutBuildTime: "Built",
        .aboutEngineVersion: "Sidecar Engine",
        .aboutEngineMode: "Active Mode",
        .aboutProtocolVersion: "Protocol",
        .aboutAcpCli: "ACP CLI",
        .aboutArchitecture: "Architecture",
        .aboutCopyDiagnostics: "Copy Diagnostics",
        .aboutDiagnosticsCopied: "Diagnostics copied to clipboard",
        .modelsAcpTitle: "Official Antigravity ACP (Gemini / Claude)",
        .modelsAcpSubtitle: "Connects to your local `agy` CLI for Gemini 4, Claude 5.5, and full agent tool execution.",
        .modelsAcpConnected: "Connected",
        .modelsAcpReady: "Ready (Standby)",
        .modelsAcpUnavailable: "CLI Not Detected",
        .modelsAcpModelsCount: "{n} cloud models available",
        .modelsProxyModeLabel: "Upstream Proxy",
        .modelsProxyAuto: "Auto",
        .modelsProxyDirect: "Direct",
        .modelsProxyCustom: "Custom",
        .modelsProxyUrlLabel: "Proxy URL",
        .modelsProxySaveBtn: "Apply Proxy",
        .modelsProxySavedToast: "ACP upstream proxy updated",
        .modelsOpenAiTitle: "OpenAI-Compatible API (Local & Custom)",
        .modelsOpenAiSubtitle: "Connect oMLX, LM Studio, Ollama, or any remote OpenAI-compatible provider (e.g. DeepSeek, OpenRouter).",
        .modelsOpenAiConnected: "Connected · {n} models",
        .modelsOpenAiDisconnected: "Not Connected",
        .modelsPresetLabel: "Provider Preset",
        .modelsBaseUrlLabel: "Base URL",
        .modelsBaseUrlPlaceholder: "http://127.0.0.1:8012/v1 or https://api.example.com/v1",
        .modelsApiKeyLabel: "API Key",
        .modelsApiKeyPlaceholder: "Optional for local servers, required for cloud APIs",
        .modelsApiKeySavedBadge: "Saved: {masked}",
        .modelsClearApiKey: "Clear Key",
        .modelsSaveAndTestBtn: "Save & Test",
        .modelsDiscoveredTitle: "Detected Models",
        .modelsEndpointUnreachable: "Unable to reach /v1/models — check Base URL, port, and API key.",
        .modelsLocalConnectedToast: "Connected — detected {n} models",
        .modelsOfflineHint: "Connect to a local or remote Agy Bot server first to configure engines.",
        .modelsGroupsTitle: "Custom Model Groups (OpenAI-Compatible)",
        .modelsAddGroupBtn: "Add Model Group",
        .modelsGroupNameLabel: "Group Name",
        .modelsGroupNamePlaceholder: "e.g. Mac Studio oMLX, Ollama, DeepSeek",
        .modelsManualModelsLabel: "Extra Model IDs",
        .modelsManualModelsPlaceholder: "Optional comma-separated IDs (e.g. deepseek-chat, deepseek-reasoner)",
        .modelsGroupDeletedToast: "Model group removed",
        .modelsEditGroupTitle: "Edit Model Group",
        .modelsNewGroupTitle: "New Model Group",
        .modelsSelectModelPlaceholder: "Select a model...",
        .modelsCustomModelIdToggle: "Custom Model ID",
        .modelsConfigureGroupsBtn: "Configure Model Groups...",
        .acpDiagEndpoint: "Endpoint",
        .settingsVoiceInput: "Voice Input",
        .voiceLocaleLabel: "Recognition Language",
        .voiceLocaleAuto: "Auto (Smart)",
        .voiceLocaleHint: "Independent from UI language. Mandarin (zh-CN) natively supports mixed Chinese & English dictation.",
        .voiceLocaleSwitchTooltip: "Speech recognition language",
        .voiceLocaleUnavailable: "Apple Speech recognizer is unavailable for {locale}. Enable Dictation for this language in macOS System Settings -> Keyboard.",
        .acpDiscoveredModels: "ACP Discovered",
        .iosScanQrTitle: "Scan Mac QR Code",
        .iosScanQrHint: "Open Agy Bot on your Mac -> Settings -> Pairing, then point the camera at the QR code.",
        .iosScanQrCameraDenied: "Camera permission is required to scan the Mac pairing QR code. Allow Camera in iOS Settings.",
        .iosManualConnectToggle: "Or enter pairing details manually",
        .iosConfirmPairBtn: "Confirm & Pair Host",
        .iosQuickSwitchModel: "Switch Model",
        .iosReadOnlyContext: "Context Window (Read-Only)",
        .iosManageOnMacHint: "Create bots, edit prompts & configure engines on Mac",
        .iosModelsEmptyHint: "No models reported by Mac host yet.",
        .iosAttachCamera: "Take Photo",
        .iosAttachPhotos: "Photo Library",
        .iosAttachFiles: "Choose File",
        .iosVoiceListening: "Listening...",
        .iosVoiceTapToStop: "Tap mic to stop",
        .iosVoiceNoMic: "Microphone unavailable on this device.",
        .iosSessionsSection: "Sessions",
        .iosNoHostTitle: "Connect Your Mac",
        .iosNoHostSubtitle: "Scan the pairing QR code from Agy Bot on your Mac (via Tailscale HTTPS) to start chatting anywhere.",
        .iosReconnectNow: "Reconnect",
        .iosDeleteSessionConfirm: "Delete this archived session from Mac host?",
        .iosDeleteSessionBtn: "Delete Session",
        .iosCopiedToast: "Copied to clipboard",
        .iosEmptyGreeting: "How can {name} help today?",
        .iosStarterChip1: "Summarize recent updates",
        .iosStarterChip2: "Review my current task",
        .iosStarterChip3: "Draft a quick plan",
        .iosJumpToBottom: "Scroll to bottom",
        .iosInterruptSend: "Interrupt & Send Now",
        .iosPairAnotherMac: "Pair Another Mac",
        .iosAppInfoSection: "App & Host Info",
        .avatarUploadBtn: "Change Avatar",
        .avatarResetBtn: "Reset",
        .avatarUploading: "Uploading...",
        .avatarUpdatedToast: "Updated avatar for \"{name}\"",
        .avatarResetToast: "Restored default avatar for \"{name}\"",
        .avatarUploadFailed: "Avatar update failed: {msg}",
        .avatarInvalidType: "Please choose a PNG, JPG, WebP, GIF, or HEIC image",
        .avatarTooLarge: "Image is too large (max 1MB after compression)",
        .settingsImport: "Import",
        .fieldInstructions: "Custom Instructions / Persona",
        .fieldMemory: "Persistent Memory",
        .inspectorPausedRoutines: "Imported Routines (Paused)",
        .inspectorPausedRoutinesHint: "Saved for reference only. Imported routines never auto-run.",
        .inspectorPausedBadge: "Paused",
        .grokImportTitle: "Import from Grok Bot",
        .grokImportSubtitle: "Migrate your Grok Bot persona, instructions, memory, and skills via a guided export prompt.",
        .grokImportStep1: "1. Copy Prompt & Paste",
        .grokImportStep2: "2. Review & Import",
        .grokImportPromptHeading: "Step 1 — Send this export prompt to your Grok Bot",
        .grokImportPromptHint: "Copy and send to your Grok Bot, then paste its reply or choose a saved .json / .md file below.",
        .grokImportCopyPrompt: "Copy Export Prompt",
        .grokImportPromptCopied: "Copied!",
        .grokImportPromptLangZh: "中文 Prompt",
        .grokImportPromptLangEn: "EN Prompt",
        .grokImportInputLabel: "Grok Bot Reply (JSON or Markdown)",
        .grokImportInputPlaceholder: "Paste the JSON or Markdown output from your Grok Bot here…",
        .grokImportChooseFile: "Choose .json / .md File…",
        .grokImportFileLoaded: "Loaded: {name}",
        .grokImportParsePreview: "Parse & Preview",
        .grokImportParsing: "Parsing...",
        .grokImportBack: "Back",
        .grokImportCommit: "Import Selected ({count})",
        .grokImportCommitting: "Importing...",
        .grokImportFormatBadge: "Format: {format}",
        .grokImportRedactedBadge: "{count} secret(s) redacted",
        .grokImportRoutinesBadge: "{count} paused routine(s)",
        .grokImportConflictExists: "Matches existing bot \"{name}\"",
        .grokImportConflictChief: "Matches Chief — will import as a new specialist copy",
        .grokImportConflictCopy: "Create Copy",
        .grokImportConflictOverwrite: "Overwrite Existing",
        .grokImportConflictSkip: "Skip",
        .grokImportSandboxLabel: "Sandbox Isolation (Recommended)",
        .grokImportDetailsToggle: "Preview Instructions & Memory",
        .grokImportEmptyInputError: "Paste Grok Bot output or choose a .json / .md file first.",
        .grokImportNoSelectionError: "Select at least one bot to import.",
        .grokImportSuccessToast: "Imported {created} new, updated {updated} bot(s)",
        .grokImportOfflineHint: "Connect to a local or remote Agy Bot server first to import bots.",
        .grokImportHostUpgradeHint: "Connected host Sidecar does not support Grok Bot import yet. Rebuild/restart the host Agy Bot Sidecar (or connect to a dev Sidecar) to enable parsing & importing.",
        .settingsJobs: "Jobs",
        .jobsTitle: "Scheduled Jobs",
        .jobsSubtitle: "Run specialist check-ins on a schedule (cron, daily, weekly, or interval), suppress noise, and escalate digests to Chief.",
        .jobsNewBtn: "New Job",
        .jobsEmptyHint: "No scheduled jobs yet. Create one or import a Grok Bot with routines.",
        .jobsPendingApprovals: "Pending Approvals",
        .jobsApproveBtn: "Approve",
        .jobsRejectBtn: "Reject",
        .jobsRunNowBtn: "Run Now",
        .jobsEditBtn: "Edit",
        .jobsHistoryTitle: "Recent Runs",
        .jobsHistoryEmpty: "No runs recorded yet.",
        .jobsSourceGrok: "Grok Import",
        .jobsStatusRunning: "Running",
        .jobsStatusSucceeded: "Succeeded",
        .jobsStatusSilent: "Silent",
        .jobsStatusFailed: "Failed",
        .jobsStatusWaitingApproval: "Waiting Approval",
        .jobsFieldTitle: "Job Title",
        .jobsFieldBot: "Owner Bot",
        .jobsFieldTarget: "Post Output To",
        .jobsFieldPrompt: "Task Prompt",
        .jobsFieldScheduleKind: "Schedule Type",
        .jobsFieldScheduleExpr: "Schedule Expression",
        .jobsKindDaily: "Daily (HH:MM)",
        .jobsKindWeekly: "Weekly (days HH:MM)",
        .jobsKindInterval: "Interval (30m / 2h)",
        .jobsKindCron: "Cron (5 fields)",
        .jobsSilentToggle: "Suppress chat message if nothing to report",
        .jobsEscalateToggle: "Also CC digest to Chief (sends to both)",
        .jobsMissedPolicyLabel: "Missed Runs (Sleep)",
        .jobsMissedSkip: "Skip missed",
        .jobsMissedCoalesce: "Run once (coalesce)",
        .jobsTimeoutMinutes: "Timeout (min)",
        .jobsConvertRoutinesBtn: "Convert to Scheduled Jobs",
        .jobsManageJobsBtn: "Manage in Settings -> Jobs",
        .jobsDeletedToast: "Scheduled job deleted",
        .jobsRunStartedToast: "Scheduled job started",
        .jobsConvertedToast: "Synced {count} imported routine(s) to Scheduled Jobs",
        .jobsApprovalApprovedToast: "Approved — executing action",
        .jobsApprovalRejectedToast: "Action rejected",
    ]

    public static let zh: [L10nKey: String] = [
        .appName: "Agy Bot",
        .statusLive: "实时在线",
        .statusConnecting: "连接中...",
        .statusReconnecting: "重连中...",
        .statusOffline: "离线",
        .statusAuthRequired: "需要配对",
        .searchPlaceholder: "搜索首席、专员或群组...",
        .newBotOrGroup: "新建专员或群组",
        .settings: "设置",
        .inspector: "档案与路由",
        .close: "关闭",
        .cancel: "取消",
        .save: "保存",
        .delete: "删除",
        .confirm: "确认",
        .copy: "复制",
        .copied: "已复制",
        .stop: "停止",
        .send: "发送",
        .attachFiles: "添加文件或图片",
        .loadOlderMessages: "加载更早消息",
        .loadingOlder: "正在加载历史...",
        .noMessagesYet: "开始与 {name} 对话吧。",
        .composerChiefPlaceholder: "给首席发消息，或直接派发多步骤任务...",
        .composerGroupPlaceholder: "在 {name} 发言（输入 @ 可点名专员）...",
        .composerBotPlaceholder: "给 {name} 发消息...",
        .quickSwitchModel: "切换模型",
        .acpCloudModels: "官方 Antigravity ACP",
        .localOpenAIModels: "本机 OpenAI 兼容模型",
        .noLocalModels: "未检测到本机模型",
        .thinkingTitle: "思考过程与工具调用",
        .thinkingLive: "正在思考...",
        .toolRunning: "正在执行工具...",
        .stepsCount: "{n} 次工具",
        .permissionTitle: "需要确认工具权限",
        .permissionDetails: "调用参数",
        .permissionApprove: "允许",
        .permissionAlwaysAllow: "始终允许 {tool}",
        .permissionWillRemember: "将记住授权：{tool}",
        .permissionReject: "拒绝",
        .settingsAutoGrants: "自动授权工具",
        .permGrantsEmpty: "暂未设置始终允许的工具。",
        .permGrantsUnsupported: "当前连接的 Sidecar 版本暂不支持持久化工具授权。",
        .permGrantsClearAll: "清空全部授权",
        .permGrantRevoke: "撤销",
        .permGrantHits: "已自动放行 {n} 次",
        .permGrantScopeGlobal: "全局",
        .permGrantScopeThread: "当前会话",
        .permGrantRevokedToast: "已撤销工具自动授权",
        .permGrantsClearedToast: "已清空所有工具自动授权",
        .createTitle: "新建专员或群组",
        .createTabBot: "垂直专员",
        .createTabGroup: "协作群组",
        .fieldName: "名称",
        .fieldRole: "职责 / 领域",
        .fieldTone: "人设与回复风格",
        .fieldEngine: "执行引擎",
        .fieldModel: "模型",
        .fieldKeywords: "路由关键词",
        .fieldSandbox: "沙箱隔离",
        .fieldDescription: "群组描述",
        .fieldMembers: "选择成员",
        .engineAcp: "官方 ACP（云端）",
        .engineLocal: "本机 OpenAI API",
        .localModelLimitShort: "本地模型在推理与工具调用稳定性上因模型而异，复杂任务可能出现循环或截断；工作区工具受沙箱与审批保护。",
        .localModelLimitHint: "本地模型提示：推理深度、上下文长度与工具调用稳定性取决于所选模型及端点配置，复杂多步任务可能出现复读或达到输出上限；重度工程任务建议使用官方 ACP 云端模型。",
        .inspectorActiveTools: "可用工具",
        .toolsAcpManaged: "由官方 ACP 托管完整工具链（工作区 / 终端 / Skills / MCP）",
        .toolsCountBadge: "已激活 {n} 项",
        .toolsChatOnlyBadge: "仅对话",
        .toolsAcpBadge: "ACP",
        .toolsApprovalCaption: "橙色工具在写入文件或执行命令前会弹窗请求确认。",
        .toolsSandboxLockedHint: "沙箱已开启：write_file、edit_file、run_command 已禁用。",
        .toolsModelUnsupportedWarn: "该本地模型不支持工具调用（HTTP 400），已自动降级为纯对话模式。",
        .createBotBtn: "创建专员",
        .createGroupBtn: "创建群组",
        .inspectorProfile: "档案与模型",
        .inspectorSession: "ACP 会话绑定",
        .inspectorHistory: "对话记录",
        .inspectorDanger: "危险操作",
        .sessionUnbound: "尚未建立会话",
        .resetSession: "重置会话",
        .clearHistory: "清空历史",
        .deleteEntity: "删除",
        .pinToTop: "置顶",
        .unpin: "取消置顶",
        .serverProfiles: "服务器切换",
        .addServer: "添加 / 配对服务器...",
        .switchServer: "切换服务器",
        .connectLocalTitle: "本机宿主机 (127.0.0.1:8790)",
        .connectTitle: "连接 Agy Bot 宿主机",
        .connectSubtitle: "本机运行 Sidecar 时自动秒连，也可通过 Tailscale HTTPS 扫码/配对码接入。",
        .connectTabUri: "配对链接",
        .connectTabCode: "配对码",
        .connectTabToken: "Token",
        .connectTabLocal: "本机直连",
        .fieldPairingUri: "粘贴 agybot://pair 链接",
        .fieldServerUrl: "服务器地址",
        .fieldPairingCode: "12 位一次性配对码",
        .fieldDeviceName: "本机设备名称",
        .fieldAccessToken: "访问 Token (agy_tok_...)",
        .fieldProfileName: "显示名称",
        .pairAndConnect: "配对并连接",
        .connectNow: "连接",
        .probingLocal: "正在探测本机 Agy Bot Sidecar...",
        .authRevokedNotice: "当前设备 Token 已失效或宿主机开启了远程强制鉴权，请重新配对。",
        .menuOpenChief: "打开 Agy Bot",
        .menuRunningCount: "{n} 个任务运行中",
        .menuUnreadCount: "{n} 条未读",
        .menuQuit: "退出 Agy Bot",
        .settingsConnections: "连接与配对",
        .settingsAppearance: "外观与语言",
        .settingsShortcuts: "快捷键",
        .settingsNotifications: "通知与角标",
        .settingsCache: "本地缓存",
        .appearanceLabel: "主题外观",
        .appearanceSystem: "跟随系统",
        .appearanceLight: "浅色模式",
        .appearanceDark: "深色模式",
        .languageLabel: "界面语言",
        .languageSystem: "跟随系统",
        .hotkeyLabel: "全局呼出快捷键",
        .hotkeyOptionSpace: "Option + Space (⌥Space)",
        .hotkeyCmdShiftA: "Command + Shift + A (⌘⇧A)",
        .hotkeyDisabled: "关闭",
        .hotkeyHint: "基于系统原生热键注册，无需开启辅助功能权限。",
        .notifEnable: "开启 macOS 原生系统通知",
        .notifSound: "播放提示音",
        .notifDockBadge: "在 Dock 图标显示未读角标",
        .clearLocalCache: "清空本地 SQLite 缓存",
        .cacheCleared: "本地缓存已清空",
        .rosterThinking: "正在思考...",
        .rosterTool: "正在执行工具...",
        .rosterReplying: "正在输出回复...",
        .rosterPermWaiting: "等待权限确认",
        .dropFilesHint: "松开即可上传图片或文件",
        .imagePreviewTitle: "图片预览",
        .revealInFinder: "在访达中显示",
        .copyPath: "复制路径",
        .fontSizeLabel: "字体大小",
        .fontSizeCompact: "紧凑",
        .fontSizeStandard: "标准",
        .fontSizeComfortable: "偏大",
        .fontSizeLarge: "特大",
        .toggleThemeTooltip: "切换浅色 / 深色主题",
        .fontSizeTooltip: "调整对话字体大小",
        .slashCommandsHint: "快捷指令",
        .cmdNewSessionTitle: "新建会话",
        .cmdNewSessionDesc: "归档当前对话至历史记录，立即开启全新空白 ACP 会话",
        .cmdResetTitle: "清空历史并重置",
        .cmdResetDesc: "清空当前会话所有消息并重置 ACP 会话",
        .cmdStopTitle: "停止当前任务",
        .cmdStopDesc: "立即中断当前正在运行的 Agent 回复",
        .newSessionStartedToast: "已归档旧会话，开启全新空白会话",
        .threadClearedToast: "已清空对话历史并重置会话",
        .runStoppedToast: "已请求停止当前任务",
        .noActiveRunToast: "当前会话没有运行中的任务",
        .queueMessage: "排队",
        .sendImmediately: "立刻发送",
        .queueMessageTooltip: "排队等待当前轮完成后发送（Enter）",
        .sendImmediatelyTooltip: "打断当前生成并立刻发送（⌘↩）",
        .queuedMessagesHeader: "排队中的消息（{n}）",
        .removeQueuedTooltip: "取消该排队消息",
        .interruptedAndSentToast: "已打断当前生成，正在立刻发送",
        .promotedQueuedToast: "已打断当前生成，立即执行该消息",
        .acpConnected: "ACP · 已连接",
        .acpStandby: "ACP · 就绪待命",
        .acpProxyIssue: "ACP · 代理不可达",
        .acpUnavailable: "ACP · 未检测到 agy",
        .acpDiagTitle: "ACP 引擎连接状态",
        .acpDiagProcess: "ACP 进程",
        .acpDiagSessions: "已加载会话",
        .acpDiagProxy: "上游代理",
        .acpDiagBinary: "agy 路径",
        .acpDiagSidecarMode: "托管模式",
        .acpDiagRemoteHost: "远程主机",
        .acpModeManaged: "内置托管",
        .acpModePlugin: "插件复用",
        .acpModeRemote: "远程宿主机",
        .acpRefreshStatus: "刷新状态",
        .acpRestartSidecar: "重启 Sidecar",
        .sessionsHistory: "历史会话",
        .newSessionAction: "新建会话",
        .activeSessionBadge: "当前",
        .untitledSession: "未命名会话",
        .noArchivedSessions: "暂无已归档的历史会话。",
        .sessionSwitchedToast: "已切换至目标会话",
        .sessionDeletedToast: "已删除归档会话",
        .contextUsageTitle: "当前上下文窗口",
        .contextUsedLabel: "已用上下文",
        .contextWindowLabel: "窗口上限",
        .contextCacheLabel: "缓存命中",
        .contextSessionIdLabel: "ACP 会话 ID",
        .contextStartNewBtn: "归档并开启新会话 (/new)",
        .startingManagedSidecar: "正在启动内置 Agy Bot 引擎...",
        .contextEstimatedTag: "估算",
        .engineBadgeBuiltIn: "Mac 内置引擎",
        .engineBadgePlugin: "Agy 插件引擎",
        .engineBadgeRemote: "远程宿主机",
        .legacyPluginBanner: "检测到旧版 Agy 插件 (v{ver}) 占用 :8790，数据已自动迁移至 ~/.agy-bot/data 并运行 Mac 内置引擎 (:{port})。升级至 v0.3.2+ 或卸载旧插件后，点「重新检测 :8790」即可统一端口。",
        .incompatibleHostError: "宿主机为旧版 v{ver}（协议不兼容），请将 Agy Bot 插件升级至 v0.3.2+。",
        .recheckPluginBtn: "重新检测 :8790",
        .voiceInputTooltip: "语音输入（macOS 实时识别）",
        .voiceListeningHint: "正在聆听...",
        .voiceStopTooltip: "停止语音输入",
        .voicePermissionDenied: "请在「系统设置 -> 隐私与安全性」中允许 Agy Bot 使用麦克风与语音识别。",
        .voiceNoMicrophoneDevice: "未检测到麦克风输入设备（Mac Studio 需外接麦克风、蓝牙耳机或使用 iPhone 连续互通麦克风）。",
        .settingsPairing: "远程配对",
        .settingsModels: "模型与引擎",
        .settingsServers: "服务器",
        .settingsGeneral: "通用",
        .settingsAbout: "关于",
        .openWebConsole: "在浏览器打开控制台",
        .fontSizePreviewText: "敏捷的 AI 助手团队实时协作，支持 Markdown 代码高亮与长上下文对话。",
        .fontSizeShortcutHint: "快捷键：⌘- 缩小 · ⌘+ 放大 · ⌘0 恢复默认",
        .pairingPairAnotherDevice: "配对其他设备...",
        .pairingHostTitle: "配对远程设备",
        .pairingHostSubtitle: "生成一次性配对码与二维码，让你的另一台 Mac（如 MBP）或移动设备通过 Tailscale 安全接入本机。",
        .pairingTailscaleReady: "Tailscale HTTPS 已就绪",
        .pairingLoopbackOnly: "仅本机环回（未检测到 Tailscale Serve）",
        .pairingTailscaleCommandHint: "在本机终端运行一次即可在 Tailnet 内开启 HTTPS 映射：",
        .pairingEndpointLabel: "远程访问地址",
        .pairingDeviceLabel: "设备备注（可选）",
        .pairingDevicePlaceholder: "例如：MacBook Pro、iPhone",
        .pairingGenerateBtn: "生成配对码",
        .pairingRegenerateBtn: "重新生成",
        .pairingCopyCode: "复制配对码",
        .pairingCopyUri: "复制配对链接",
        .pairingExpiresIn: "{time} 后失效",
        .pairingExpired: "配对码已过期，请重新生成",
        .pairingDevicesTitle: "已配对设备",
        .pairingNoDevices: "暂无已配对的远程设备。",
        .pairingRevokeBtn: "吊销",
        .pairingRevokedToast: "已吊销该设备访问权限",
        .pairingNewDeviceToast: "新设备已完成配对：{name}",
        .pairingRemoteOnlyHint: "当前正连接至远程宿主机（{name}）。出于安全限制，生成新配对码仅支持在宿主机本机的「设置 -> 远程配对」中操作。",
        .pairingNotConnectedHint: "请先启动或连接到本机 Agy Bot 引擎后再生成配对码。",
        .pairingLocalhostWarning: "当前地址为本机 127.0.0.1，其他设备无法直连。请先开启 Tailscale Serve 或填入可访问的 HTTPS 地址。",
        .aboutSubtitle: "原生 macOS 多智能体协同工作台",
        .aboutAppVersion: "客户端版本",
        .aboutBuildTime: "构建时间",
        .aboutEngineVersion: "引擎版本",
        .aboutEngineMode: "当前模式",
        .aboutProtocolVersion: "协议版本",
        .aboutAcpCli: "ACP 路径",
        .aboutArchitecture: "运行架构",
        .aboutCopyDiagnostics: "复制诊断信息",
        .aboutDiagnosticsCopied: "诊断信息已复制到剪贴板",
        .modelsAcpTitle: "官方 Antigravity ACP（Gemini / Claude）",
        .modelsAcpSubtitle: "通过本机 `agy` CLI 调用 Gemini 4、Claude 5.5 及完整工具链执行能力。",
        .modelsAcpConnected: "已连接",
        .modelsAcpReady: "已就绪（待命）",
        .modelsAcpUnavailable: "未检测到 agy CLI",
        .modelsAcpModelsCount: "可用云端模型 {n} 个",
        .modelsProxyModeLabel: "上游代理",
        .modelsProxyAuto: "自动检测",
        .modelsProxyDirect: "直连",
        .modelsProxyCustom: "自定义",
        .modelsProxyUrlLabel: "代理地址",
        .modelsProxySaveBtn: "保存代理",
        .modelsProxySavedToast: "ACP 上游代理已更新",
        .modelsOpenAiTitle: "OpenAI 兼容模型（本地 / 自定义 API）",
        .modelsOpenAiSubtitle: "支持 oMLX、LM Studio、Ollama 等本地推理服务，也可填写任意远程 OpenAI 兼容 API（如 DeepSeek、OpenRouter 等）。",
        .modelsOpenAiConnected: "已连接 · {n} 个模型",
        .modelsOpenAiDisconnected: "未连接",
        .modelsPresetLabel: "预设服务",
        .modelsBaseUrlLabel: "接口地址",
        .modelsBaseUrlPlaceholder: "http://127.0.0.1:8012/v1 或 https://api.example.com/v1",
        .modelsApiKeyLabel: "API Key",
        .modelsApiKeyPlaceholder: "本地服务可留空（如已设鉴权或用云端 API 则必填）",
        .modelsApiKeySavedBadge: "已保存：{masked}",
        .modelsClearApiKey: "清除密钥",
        .modelsSaveAndTestBtn: "保存并测试连接",
        .modelsDiscoveredTitle: "已识别可用模型",
        .modelsEndpointUnreachable: "无法连接 /v1/models，请检查地址、端口或 API Key。",
        .modelsLocalConnectedToast: "连接成功，检测到 {n} 个可用模型",
        .modelsOfflineHint: "请先连接本机或远程 Agy Bot 服务器后再配置模型引擎。",
        .modelsGroupsTitle: "自定义模型分组（OpenAI 兼容）",
        .modelsAddGroupBtn: "新增模型分组",
        .modelsGroupNameLabel: "分组名称",
        .modelsGroupNamePlaceholder: "例如：本机 oMLX、Ollama、DeepSeek 云端",
        .modelsManualModelsLabel: "手动模型列表",
        .modelsManualModelsPlaceholder: "可选，逗号分隔（例如 deepseek-chat, deepseek-reasoner）",
        .modelsGroupDeletedToast: "已删除该模型分组",
        .modelsEditGroupTitle: "编辑模型分组",
        .modelsNewGroupTitle: "新建模型分组",
        .modelsSelectModelPlaceholder: "请选择模型...",
        .modelsCustomModelIdToggle: "手动输入模型 ID",
        .modelsConfigureGroupsBtn: "去配置模型分组…",
        .acpDiagEndpoint: "服务地址",
        .settingsVoiceInput: "语音输入",
        .voiceLocaleLabel: "识别语言",
        .voiceLocaleAuto: "自动（智能识别）",
        .voiceLocaleHint: "与界面语言独立。简体中文（zh-CN）原生支持中英文混合听写。",
        .voiceLocaleSwitchTooltip: "切换语音识别语言",
        .voiceLocaleUnavailable: "当前系统不支持 {locale} 语音识别，请在 macOS「系统设置 -> 键盘 -> 听写」中启用对应语言。",
        .acpDiscoveredModels: "ACP 自动发现",
        .iosScanQrTitle: "扫描 Mac 配对二维码",
        .iosScanQrHint: "在 Mac 版 Agy Bot 打开「设置 -> 远程配对」，将镜头对准二维码即可秒连。",
        .iosScanQrCameraDenied: "需要相机权限以扫描 Mac 配对二维码，请在 iOS 设置中开启相机权限。",
        .iosManualConnectToggle: "或手动输入配对信息",
        .iosConfirmPairBtn: "确认配对并连接",
        .iosQuickSwitchModel: "切换模型",
        .iosReadOnlyContext: "上下文窗口（只读）",
        .iosManageOnMacHint: "新建专员、编辑人设与配置引擎请在 Mac 端完成",
        .iosModelsEmptyHint: "Mac 宿主机暂未上报可用模型。",
        .iosAttachCamera: "拍照",
        .iosAttachPhotos: "照片图库",
        .iosAttachFiles: "选取文件",
        .iosVoiceListening: "正在聆听...",
        .iosVoiceTapToStop: "轻点麦克风停止",
        .iosVoiceNoMic: "当前设备无可用麦克风。",
        .iosSessionsSection: "会话历史",
        .iosNoHostTitle: "连接你的 Mac 宿主机",
        .iosNoHostSubtitle: "扫描 Mac 端 Agy Bot 的 Tailscale HTTPS 配对二维码，随时随地轻便对话。",
        .iosReconnectNow: "重新连接",
        .iosDeleteSessionConfirm: "确定从 Mac 宿主机删除这条归档会话吗？",
        .iosDeleteSessionBtn: "删除会话",
        .iosCopiedToast: "已复制到剪贴板",
        .iosEmptyGreeting: "{name} 随时待命，想聊点什么？",
        .iosStarterChip1: "帮我总结今天的关键进展",
        .iosStarterChip2: "排查一下手头这个任务",
        .iosStarterChip3: "快速列一个行动方案",
        .iosJumpToBottom: "回到底部",
        .iosInterruptSend: "打断并立刻发送",
        .iosPairAnotherMac: "配对另一台 Mac",
        .iosAppInfoSection: "客户端与宿主机信息",
        .avatarUploadBtn: "更换头像",
        .avatarResetBtn: "恢复默认",
        .avatarUploading: "上传中...",
        .avatarUpdatedToast: "已更新「{name}」头像",
        .avatarResetToast: "已恢复「{name}」默认头像",
        .avatarUploadFailed: "头像更新失败：{msg}",
        .avatarInvalidType: "请选择 PNG、JPG、WebP、GIF 或 HEIC 图片",
        .avatarTooLarge: "图片过大（压缩后需小于 1MB）",
        .settingsImport: "数据导入",
        .fieldInstructions: "详细人设与行为规则",
        .fieldMemory: "长期记忆与偏好",
        .inspectorPausedRoutines: "已导入例程（默认暂停）",
        .inspectorPausedRoutinesHint: "仅作为参考备注留存，导入的例程不会自动触发执行。",
        .inspectorPausedBadge: "已暂停",
        .grokImportTitle: "从 Grok Bot 导入",
        .grokImportSubtitle: "通过引导式迁移 Prompt，把你的 Grok Bot 人设、规则、记忆与技能导入为 Agy Bot 专员。",
        .grokImportStep1: "1. 复制提示词并粘贴",
        .grokImportStep2: "2. 预览与确认导入",
        .grokImportPromptHeading: "第一步 — 将此导出提示词发送给你的 Grok Bot",
        .grokImportPromptHint: "复制发送给 Grok Bot 后，把它的回复直接粘贴到下方，或选择保存的 .json / .md 文件。",
        .grokImportCopyPrompt: "一键复制迁移 Prompt",
        .grokImportPromptCopied: "已复制",
        .grokImportPromptLangZh: "中文提示词",
        .grokImportPromptLangEn: "英文提示词",
        .grokImportInputLabel: "Grok Bot 回复内容（支持 JSON 或 Markdown）",
        .grokImportInputPlaceholder: "将 Grok Bot 返回的 JSON 或 Markdown 文本粘贴到这里…",
        .grokImportChooseFile: "选择 .json / .md 文件…",
        .grokImportFileLoaded: "已载入：{name}",
        .grokImportParsePreview: "解析并预览",
        .grokImportParsing: "正在解析...",
        .grokImportBack: "上一步",
        .grokImportCommit: "确认导入（{count} 个）",
        .grokImportCommitting: "正在导入...",
        .grokImportFormatBadge: "识别格式：{format}",
        .grokImportRedactedBadge: "已脱敏 {count} 处凭证",
        .grokImportRoutinesBadge: "{count} 条暂停例程",
        .grokImportConflictExists: "与现有专员「{name}」重名",
        .grokImportConflictChief: "与首席重名，将自动作为新专员副本导入",
        .grokImportConflictCopy: "新建副本",
        .grokImportConflictOverwrite: "覆盖已有专员",
        .grokImportConflictSkip: "跳过此项",
        .grokImportSandboxLabel: "开启沙箱隔离（推荐）",
        .grokImportDetailsToggle: "展开查看人设与记忆摘要",
        .grokImportEmptyInputError: "请先粘贴 Grok Bot 输出内容，或选择 .json / .md 文件。",
        .grokImportNoSelectionError: "请至少勾选一个要导入的 Bot。",
        .grokImportSuccessToast: "导入完成：新建 {created} 个，覆盖更新 {updated} 个",
        .grokImportOfflineHint: "请先连接到本地或远程 Agy Bot 宿主机再导入数据。",
        .grokImportHostUpgradeHint: "当前连接的宿主机 Sidecar 尚未包含 Grok Bot 导入接口。请重启/更新宿主机 Agy Bot（或在 Servers 切换到新版测试端口）以启用解析与导入。",
        .settingsJobs: "定时任务",
        .jobsTitle: "定时任务",
        .jobsSubtitle: "按 Cron / 每日 / 每周 / 间隔自动调度专员巡检，支持无变化静默降噪、自动向首席汇报与外部操作审批门禁。",
        .jobsNewBtn: "新建任务",
        .jobsEmptyHint: "暂无定时任务。点击右上角新建，或导入包含例程的 Grok Bot。",
        .jobsPendingApprovals: "待审批操作",
        .jobsApproveBtn: "批准执行",
        .jobsRejectBtn: "拒绝",
        .jobsRunNowBtn: "立即运行",
        .jobsEditBtn: "编辑",
        .jobsHistoryTitle: "最近执行台账",
        .jobsHistoryEmpty: "暂无执行记录。",
        .jobsSourceGrok: "Grok 导入",
        .jobsStatusRunning: "执行中",
        .jobsStatusSucceeded: "成功",
        .jobsStatusSilent: "静默无变化",
        .jobsStatusFailed: "失败",
        .jobsStatusWaitingApproval: "待审批",
        .jobsFieldTitle: "任务名称",
        .jobsFieldBot: "执行专员",
        .jobsFieldTarget: "结果投递会话",
        .jobsFieldPrompt: "执行指令（Prompt）",
        .jobsFieldScheduleKind: "调度类型",
        .jobsFieldScheduleExpr: "调度表达式",
        .jobsKindDaily: "每日定时 (HH:MM)",
        .jobsKindWeekly: "每周定时 (周几 HH:MM)",
        .jobsKindInterval: "固定间隔 (30m / 2h)",
        .jobsKindCron: "Cron 表达式 (5段)",
        .jobsSilentToggle: "无实质变化时静默记录（不发聊天消息）",
        .jobsEscalateToggle: "同时抄送一份摘要给 Chief（双边投递）",
        .jobsMissedPolicyLabel: "休眠错过策略",
        .jobsMissedSkip: "跳过过期任务",
        .jobsMissedCoalesce: "唤醒后合并补跑一次",
        .jobsTimeoutMinutes: "超时上限（分钟）",
        .jobsConvertRoutinesBtn: "转为定时任务",
        .jobsManageJobsBtn: "前往设置 → 定时任务管理",
        .jobsDeletedToast: "已删除定时任务",
        .jobsRunStartedToast: "已触发立即执行",
        .jobsConvertedToast: "已将 {count} 条导入例程转为定时任务",
        .jobsApprovalApprovedToast: "已批准，正在继续执行",
        .jobsApprovalRejectedToast: "已拒绝该外部操作",
    ]

    public static func text(_ key: L10nKey, lang: AppLanguage, vars: [String: String] = [:]) -> String {
        let dict = lang.resolvedCode == "zh" ? zh : en
        var str = dict[key] ?? en[key] ?? key.rawValue
        for (k, v) in vars {
            str = str.replacingOccurrences(of: "{\(k)}", with: v)
        }
        return str
    }
}
