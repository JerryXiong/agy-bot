import SwiftUI
import AppKit
import AgyBotCore

struct RosterSidebarView: View {
    @Bindable var store: AppStore
    @State private var searchText = ""
    @State private var showAcpDiagPopover = false
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.openSettings) private var openSettings

    private var filteredEntities: [Entity] {
        let q = searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return store.entities }
        return store.entities.filter {
            $0.name.lowercased().contains(q)
                || $0.role.lowercased().contains(q)
                || $0.keywords.lowercased().contains(q)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            // Top Server Switcher & Quick Create Bar
            HStack(spacing: 8) {
                Menu {
                    ForEach(store.profiles) { profile in
                        Button {
                            Task { await store.connect(to: profile) }
                        } label: {
                            HStack {
                                Image(systemName: profile.kind == .local ? "desktopcomputer" : "network")
                                Text(profile.name)
                                if profile.id == store.activeProfileId {
                                    Image(systemName: "checkmark")
                                }
                            }
                        }
                    }
                    if !store.profiles.isEmpty { Divider() }
                    Button {
                        store.showOnboardingSheet = true
                    } label: {
                        Label(store.t(.addServer), systemImage: "plus.circle")
                    }
                    if store.isLocalHostConnected {
                        Button {
                            openSettingsTab(.pairing)
                        } label: {
                            Label(store.t(.pairingPairAnotherDevice), systemImage: "qrcode")
                        }
                    }
                    Divider()
                    Button {
                        openSettingsTab(nil)
                    } label: {
                        Label("\(store.t(.settings))...", systemImage: "gearshape")
                    }
                } label: {
                    HStack(spacing: 7) {
                        Circle()
                            .fill(statusDotColor)
                            .frame(width: 8, height: 8)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(sidebarEngineTitle)
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(sidebarEngineTint)
                                .lineLimit(1)
                            Text(sidebarEngineSubtitle)
                                .font(.system(size: 10.5))
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                        Spacer(minLength: 2)
                        Image(systemName: "chevron.up.chevron.down")
                            .font(.system(size: 9.5, weight: .semibold))
                            .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 6)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(sidebarEngineTint.opacity(colorScheme == .dark ? 0.14 : 0.08))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .strokeBorder(sidebarEngineTint.opacity(0.28), lineWidth: 0.7)
                    )
                }
                .menuStyle(.borderlessButton)

                Button {
                    store.showCreateSheet = true
                } label: {
                    Image(systemName: "square.and.pencil")
                        .font(.system(size: 14, weight: .medium))
                        .frame(width: 28, height: 28)
                        .background(
                            RoundedRectangle(cornerRadius: 7, style: .continuous)
                                .fill(AgyTheme.accent(colorScheme).opacity(0.14))
                        )
                        .foregroundStyle(AgyTheme.accent(colorScheme))
                }
                .buttonStyle(.plain)
                .help(store.t(.newBotOrGroup))
            }
            .padding(.horizontal, 12)
            .padding(.top, 10)
            .padding(.bottom, 8)

            // Search Field
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                TextField(store.t(.searchPlaceholder), text: $searchText)
                    .textFieldStyle(.plain)
                    .font(.system(size: 12.5))
                if !searchText.isEmpty {
                    Button {
                        searchText = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 9)
            .padding(.vertical, 6)
            .background(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(Color.primary.opacity(0.055))
            )
            .padding(.horizontal, 12)
            .padding(.bottom, 8)

            Divider().overlay(AgyTheme.hairline(colorScheme))

            // Roster List
            ScrollView {
                LazyVStack(spacing: 2) {
                    ForEach(filteredEntities) { entity in
                        RosterRowView(
                            entity: entity,
                            isSelected: store.selectedThreadId == entity.id,
                            store: store
                        )
                        .onTapGesture {
                            store.selectThread(entity.id)
                        }
                        .contextMenu {
                            if entity.kind != .chief {
                                Button {
                                    Task {
                                        await store.updateBot(id: entity.id, patch: BotUpdatePatch(pinned: !entity.pinned))
                                    }
                                } label: {
                                    Label(
                                        entity.pinned ? store.t(.unpin) : store.t(.pinToTop),
                                        systemImage: entity.pinned ? "pin.slash" : "pin"
                                    )
                                }
                            }
                            if entity.kind != .group {
                                Button {
                                    Task { await store.resetBotSession(id: entity.id) }
                                } label: {
                                    Label(store.t(.resetSession), systemImage: "arrow.counterclockwise")
                                }
                            }
                            Button {
                                Task { await store.clearThreadHistory(id: entity.id) }
                            } label: {
                                Label(store.t(.clearHistory), systemImage: "trash")
                            }
                            if entity.kind != .chief {
                                Divider()
                                Button(role: .destructive) {
                                    Task { await store.deleteBot(id: entity.id) }
                                } label: {
                                    Label(store.t(.deleteEntity), systemImage: "minus.circle")
                                }
                            }
                        }
                    }
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
            }

            Divider().overlay(AgyTheme.hairline(colorScheme))

            // Bottom ACP Engine Status Bar + Diagnostics Popover
            acpStatusFooterBar

            // Subtle Version & Build Commit Strip (click -> Settings > About)
            versionFooterStrip
        }
        .background(.ultraThinMaterial)
    }

    private var acpStatusSummary: (color: Color, label: String) {
        if case .offline = store.connectionStatus {
            return (.red, store.t(.statusOffline))
        }
        if case .idle = store.connectionStatus {
            return (.gray, store.t(.statusOffline))
        }
        guard let health = store.serverHealth else {
            return (store.acpAvailable ? .teal : .orange, store.acpAvailable ? store.t(.acpStandby) : store.t(.statusConnecting))
        }
        if health.acpAvailable == false {
            return (.red, store.t(.acpUnavailable))
        }
        if let proxy = health.acpProxy,
           let url = proxy.effectiveUrl, !url.isEmpty,
           proxy.reachable == false {
            return (.orange, store.t(.acpProxyIssue))
        }
        if health.acpConnection?.connected == true {
            return (.green, store.t(.acpConnected))
        }
        return (.teal, store.t(.acpStandby))
    }

    private var originBadgeText: String? {
        switch store.sidecarOrigin {
        case .managedBuiltIn: return store.t(.acpModeManaged)
        case .externalPlugin: return store.t(.acpModePlugin)
        case .remote: return store.t(.acpModeRemote)
        case .unknown: return nil
        }
    }

    private var acpStatusFooterBar: some View {
        let info = acpStatusSummary
        return HStack(spacing: 4) {
            Button {
                showAcpDiagPopover.toggle()
                Task { await store.refreshServerHealth() }
            } label: {
                HStack(spacing: 7) {
                    Circle()
                        .fill(info.color)
                        .frame(width: 7.5, height: 7.5)
                    Text(info.label)
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    if let badge = originBadgeText {
                        Text(badge)
                            .font(.system(size: 10, weight: .medium))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Capsule().fill(Color.primary.opacity(0.06)))
                    }
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.system(size: 8.5, weight: .semibold))
                        .foregroundStyle(.tertiary)
                }
                .padding(.leading, 12)
                .padding(.trailing, 6)
                .padding(.vertical, 8)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .popover(isPresented: $showAcpDiagPopover, arrowEdge: .top) {
                acpDiagnosticsPopover
            }

            Divider()
                .frame(height: 16)
                .overlay(AgyTheme.hairline(colorScheme))

            Button {
                openSettingsTab(nil)
            } label: {
                Image(systemName: "gearshape")
                    .font(.system(size: 13.5, weight: .medium))
                    .foregroundStyle(.secondary)
                    .frame(width: 30, height: 28)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("\(store.t(.settings)) (⌘,) · \(AppBuildInfo.displayVersion(fallbackServerVersion: store.serverHealth?.version))")
            .padding(.trailing, 6)
        }
    }

    private var versionFooterStrip: some View {
        let clientLabel = AppBuildInfo.compactBadge(fallbackServerVersion: store.serverHealth?.version)
        let clientCommit = AppBuildInfo.gitCommit
        let serverCommit = store.serverHealth?.buildCommit?.trimmingCharacters(in: .whitespacesAndNewlines)
        let showServerCommit =
            serverCommit != nil
            && !(serverCommit ?? "").isEmpty
            && serverCommit != clientCommit

        return Button {
            openSettingsTab(.about)
        } label: {
            HStack(spacing: 6) {
                Text(clientLabel)
                    .font(.system(size: 10, weight: .medium, design: .monospaced))
                    .foregroundStyle(.secondary.opacity(0.85))
                    .lineLimit(1)
                Spacer(minLength: 4)
                if showServerCommit, let srv = serverCommit {
                    Text("srv \(srv)")
                        .font(.system(size: 9.5, weight: .medium, design: .monospaced))
                        .foregroundStyle(.orange)
                        .padding(.horizontal, 5)
                        .padding(.vertical, 1)
                        .background(Capsule().fill(Color.orange.opacity(0.12)))
                } else if let built = AppBuildInfo.buildTime {
                    Text(built)
                        .font(.system(size: 9.5, design: .monospaced))
                        .foregroundStyle(.tertiary)
                        .lineLimit(1)
                }
            }
            .padding(.horizontal, 12)
            .padding(.top, 2)
            .padding(.bottom, 6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(store.t(.settingsAbout))
    }

    private func openSettingsTab(_ tab: SettingsTab?) {
        if let tab {
            store.settingsTab = tab
        }
        NSApp.activate(ignoringOtherApps: true)
        openSettings()
    }

    private var acpDiagnosticsPopover: some View {
        let health = store.serverHealth
        let conn = health?.acpConnection
        let proxy = health?.acpProxy
        let info = acpStatusSummary

        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 7) {
                Circle().fill(info.color).frame(width: 8, height: 8)
                Text(store.t(.acpDiagTitle))
                    .font(.system(size: 12.5, weight: .semibold))
                Spacer()
                if let ver = health?.formattedVersion {
                    Text(ver)
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundStyle(.secondary)
                }
            }

            Divider()

            VStack(alignment: .leading, spacing: 6) {
                diagRow(
                    store.t(.aboutAppVersion),
                    value: AppBuildInfo.displayVersion(fallbackServerVersion: health?.version),
                    monospaced: true
                )
                if let badge = originBadgeText {
                    diagRow(
                        store.t(.acpDiagSidecarMode),
                        value: health?.pid.map { "\(badge) (PID \($0))" } ?? badge
                    )
                }

                if let url = store.activeProfile?.baseURL, !url.isEmpty {
                    diagRow(store.t(.acpDiagEndpoint), value: url, monospaced: true)
                }

                diagRow(
                    store.t(.acpDiagProcess),
                    value: conn?.connected == true
                        ? (conn?.pid.map { "Connected (PID \($0))" } ?? "Connected")
                        : (health?.acpAvailable == true ? "Standby" : "Unavailable"),
                    valueColor: conn?.connected == true ? .green : (health?.acpAvailable == true ? .teal : .red)
                )

                if let loaded = conn?.loadedSessionsCount {
                    let respawnNote = (conn?.respawnCount ?? 0) > 0 ? " · respawns \(conn!.respawnCount!)" : ""
                    diagRow(store.t(.acpDiagSessions), value: "\(loaded)\(respawnNote)")
                }

                if let proxyUrl = proxy?.effectiveUrl, !proxyUrl.isEmpty {
                    let ok = proxy?.reachable != false
                    diagRow(
                        store.t(.acpDiagProxy),
                        value: "\(proxyUrl) · \(ok ? "OK" : "Unreachable")",
                        valueColor: ok ? .green : .orange
                    )
                } else {
                    diagRow(store.t(.acpDiagProxy), value: "Direct")
                }

                if let bin = health?.acpBin, !bin.isEmpty {
                    diagRow(store.t(.acpDiagBinary), value: bin, monospaced: true)
                }

                if let exitReason = conn?.lastExitReason, !exitReason.isEmpty {
                    Text(exitReason)
                        .font(.system(size: 10.5))
                        .foregroundStyle(.orange)
                        .lineLimit(2)
                        .padding(.top, 2)
                }

                if let legacyVer = store.detectedLegacyPluginVersion {
                    let portText = store.activePort.map(String.init) ?? "8792"
                    VStack(alignment: .leading, spacing: 6) {
                        Text(store.t(.legacyPluginBanner, vars: ["ver": legacyVer, "port": portText]))
                            .font(.system(size: 10.5))
                            .foregroundStyle(.orange)
                            .fixedSize(horizontal: false, vertical: true)
                        Button {
                            showAcpDiagPopover = false
                            Task { await store.resolveLocalEngineAndConnect() }
                        } label: {
                            Label(store.t(.recheckPluginBtn), systemImage: "arrow.triangle.2.circlepath")
                                .font(.system(size: 11, weight: .semibold))
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                    }
                    .padding(8)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(Color.orange.opacity(0.1))
                    )
                    .padding(.top, 4)
                }
            }

            Divider()

            HStack(spacing: 8) {
                Button {
                    Task { await store.refreshServerHealth() }
                } label: {
                    Label(store.t(.acpRefreshStatus), systemImage: "arrow.clockwise")
                        .font(.system(size: 11.5, weight: .medium))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Spacer()

                if store.sidecarOrigin == .managedBuiltIn || store.sidecarOrigin == .externalPlugin {
                    Button {
                        showAcpDiagPopover = false
                        Task { await store.restartSidecar() }
                    } label: {
                        Label(store.t(.acpRestartSidecar), systemImage: "bolt.horizontal.circle")
                            .font(.system(size: 11.5, weight: .medium))
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
            }
        }
        .padding(12)
        .frame(width: 300)
    }

    private func diagRow(
        _ label: String,
        value: String,
        valueColor: Color = .primary,
        monospaced: Bool = false
    ) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(label)
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
            Spacer(minLength: 6)
            Text(value)
                .font(monospaced ? .system(size: 10.5, design: .monospaced) : .system(size: 11, weight: .medium))
                .foregroundStyle(valueColor)
                .lineLimit(1)
                .truncationMode(.middle)
        }
    }

    private var sidebarEngineTitle: String {
        let portSuffix: String = {
            if let port = store.activePort, port != 8790 {
                return " :\(port)"
            }
            return ""
        }()
        switch store.sidecarOrigin {
        case .managedBuiltIn:
            return "\(store.t(.engineBadgeBuiltIn))\(portSuffix)"
        case .externalPlugin:
            return "\(store.t(.engineBadgePlugin))\(portSuffix)"
        case .remote:
            return store.activeProfile?.name ?? store.t(.engineBadgeRemote)
        case .unknown:
            return store.activeProfile?.name ?? store.t(.appName)
        }
    }

    private var sidebarEngineSubtitle: String {
        if let ver = store.serverHealth?.version, !ver.isEmpty, store.connectionStatus == .live {
            return "\(statusText) · v\(ver)"
        }
        return statusText
    }

    private var sidebarEngineTint: Color {
        switch store.sidecarOrigin {
        case .managedBuiltIn: return AgyTheme.accent(colorScheme)
        case .externalPlugin: return .green
        case .remote: return .purple
        case .unknown: return .primary
        }
    }

    private var statusDotColor: Color {
        switch store.connectionStatus {
        case .live: return .green
        case .connecting, .probing, .reconnecting: return .orange
        case .authRequired: return .yellow
        case .offline, .idle: return .red
        }
    }

    private var statusText: String {
        switch store.connectionStatus {
        case .live: return store.t(.statusLive)
        case .probing: return store.t(.probingLocal)
        case .connecting: return store.t(.statusConnecting)
        case .reconnecting: return store.t(.statusReconnecting)
        case .authRequired: return store.t(.statusAuthRequired)
        case .offline, .idle: return store.t(.statusOffline)
        }
    }
}

private struct RosterRowView: View {
    let entity: Entity
    let isSelected: Bool
    @Bindable var store: AppStore

    @Environment(\.colorScheme) private var colorScheme

    private var liveInfo: (ring: EntityAvatarView.LiveRingMode, subtitle: String?) {
        if !store.pendingPermissions(for: entity.id).isEmpty {
            return (.permission, store.t(.rosterPermWaiting))
        }
        guard store.runningThreadIds.contains(entity.id) else {
            return (.none, nil)
        }
        if let run = store.activeRuns(for: entity.id).first {
            let st = run.status.lowercased()
            if st == "tool_calling" { return (.running, store.t(.rosterTool)) }
            if st == "streaming" || !run.partialText.isEmpty { return (.running, store.t(.rosterReplying)) }
            return (.running, store.t(.rosterThinking))
        }
        return (.running, store.t(.rosterThinking))
    }

    var body: some View {
        let live = liveInfo
        HStack(spacing: 10) {
            EntityAvatarView(
                entity: entity,
                allEntities: store.entities,
                client: store.currentAPIClient(),
                size: 38,
                liveRingMode: live.ring
            )

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    Text(entity.name)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(isSelected ? Color.white : Color.primary)
                        .lineLimit(1)
                    if entity.pinned {
                        Image(systemName: "pin.fill")
                            .font(.system(size: 9))
                            .foregroundStyle(isSelected ? Color.white.opacity(0.8) : .secondary)
                    }
                    Spacer(minLength: 4)
                    if !entity.lastTime.isEmpty {
                        Text(entity.lastTime)
                            .font(.system(size: 10.5).monospacedDigit())
                            .foregroundStyle(isSelected ? Color.white.opacity(0.75) : .secondary)
                    }
                }

                HStack(spacing: 6) {
                    if let statusSubtitle = live.subtitle {
                        Text(statusSubtitle)
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundStyle(
                                isSelected
                                    ? Color.white.opacity(0.92)
                                    : (live.ring == .permission ? Color.orange : AgyTheme.accent(colorScheme))
                            )
                            .lineLimit(1)
                    } else {
                        Text(entity.lastPreview.isEmpty ? entity.role : entity.lastPreview)
                            .font(.system(size: 11.5))
                            .foregroundStyle(isSelected ? Color.white.opacity(0.8) : .secondary)
                            .lineLimit(1)
                    }

                    Spacer(minLength: 4)

                    if entity.unread > 0 && !isSelected {
                        Text(entity.unread > 99 ? "99+" : "\(entity.unread)")
                            .font(.system(size: 10.5, weight: .bold).monospacedDigit())
                            .foregroundStyle(.white)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1.5)
                            .background(Capsule().fill(AgyTheme.accent(colorScheme)))
                    }
                }
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(isSelected ? AgyTheme.accent(colorScheme) : Color.clear)
        )
        .contentShape(Rectangle())
    }
}
