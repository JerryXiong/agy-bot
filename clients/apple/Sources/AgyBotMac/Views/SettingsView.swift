import SwiftUI
import AppKit
import CoreImage
import CoreImage.CIFilterBuiltins
import AgyBotCore

struct SettingsView: View {
    @Bindable var store: AppStore
    @Environment(\.colorScheme) private var colorScheme

    @State private var showAddServerSheet = false
    @State private var pairingUrlInput = ""
    @State private var pairingDeviceLabel = ""
    @State private var copiedField: String?
    @State private var copyFeedbackTask: Task<Void, Never>?

    var body: some View {
        TabView(selection: $store.settingsTab) {
            appearanceTab
                .tabItem { Label(store.t(.settingsAppearance), systemImage: "paintbrush") }
                .tag(SettingsTab.appearance)

            pairingTab
                .tabItem { Label(store.t(.settingsPairing), systemImage: "qrcode") }
                .tag(SettingsTab.pairing)

            serversTab
                .tabItem { Label(store.t(.settingsServers), systemImage: "network") }
                .tag(SettingsTab.servers)

            generalTab
                .tabItem { Label(store.t(.settingsGeneral), systemImage: "slider.horizontal.3") }
                .tag(SettingsTab.general)

            aboutTab
                .tabItem { Label(store.t(.settingsAbout), systemImage: "info.circle") }
                .tag(SettingsTab.about)
        }
        .padding(16)
        .sheet(isPresented: $showAddServerSheet) {
            ConnectionOnboardingSheet(store: store)
        }
        .onChange(of: store.hostPairingInfo?.recommendedUrl) { _, newUrl in
            if pairingUrlInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
               let newUrl, !newUrl.isEmpty {
                pairingUrlInput = newUrl
            }
        }
    }

    // MARK: - 1. Appearance (Theme, Font Size, Language)

    private var appearanceTab: some View {
        Form {
            Section {
                Picker(store.t(.appearanceLabel), selection: $store.appearance) {
                    Text(store.t(.appearanceSystem)).tag(AppAppearance.system)
                    Text(store.t(.appearanceLight)).tag(AppAppearance.light)
                    Text(store.t(.appearanceDark)).tag(AppAppearance.dark)
                }
                .pickerStyle(.segmented)
            } header: {
                Text(store.t(.appearanceLabel))
            }

            Section {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Picker(store.t(.fontSizeLabel), selection: $store.fontSize) {
                            Text(store.t(.fontSizeCompact)).tag(FontSizeLevel.compact)
                            Text(store.t(.fontSizeStandard)).tag(FontSizeLevel.standard)
                            Text(store.t(.fontSizeComfortable)).tag(FontSizeLevel.comfortable)
                            Text(store.t(.fontSizeLarge)).tag(FontSizeLevel.large)
                        }
                        .pickerStyle(.segmented)
                        .labelsHidden()

                        Text(String(format: "%.1f pt", store.fontSize.bodySize))
                            .font(.system(size: 11.5, weight: .medium, design: .monospaced))
                            .foregroundStyle(.secondary)
                            .frame(width: 52, alignment: .trailing)
                    }

                    Text(store.t(.fontSizePreviewText))
                        .font(.system(size: store.fontSize.bodySize))
                        .foregroundStyle(.primary)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .fill(Color.primary.opacity(0.045))
                        )

                    Text(store.t(.fontSizeShortcutHint))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .padding(.vertical, 2)
            } header: {
                Text(store.t(.fontSizeLabel))
            }

            Section {
                Picker(store.t(.languageLabel), selection: $store.language) {
                    Text(store.t(.languageSystem)).tag(AppLanguage.system)
                    Text("English").tag(AppLanguage.en)
                    Text("简体中文").tag(AppLanguage.zh)
                }
            } header: {
                Text(store.t(.languageLabel))
            }
        }
        .formStyle(.grouped)
    }

    // MARK: - 2. Pairing (Host QR / 12-Char Code / Paired Devices)

    private var pairingTab: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if store.isLocalHostConnected {
                    hostPairingHeaderCard
                    if let activeCode = store.activePairingCode {
                        activePairingCodeCard(activeCode)
                    }
                    pairedDevicesCard
                } else {
                    nonLocalHostPairingCard
                }
            }
            .padding(.vertical, 4)
            .padding(.horizontal, 2)
        }
        .task(id: store.activeProfileId) {
            if store.isLocalHostConnected {
                await store.refreshHostPairingData()
                if let rec = store.hostPairingInfo?.recommendedUrl, !rec.isEmpty {
                    pairingUrlInput = rec
                }
            }
        }
    }

    private var hostPairingHeaderCard: some View {
        let info = store.hostPairingInfo
        let port = store.activePort ?? 8790
        let tailscaleCmd = "tailscale serve --bg --https=\(port) http://127.0.0.1:\(port)"
        let resolvedUrl = pairingUrlInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let isLoopbackTarget = resolvedUrl.contains("127.0.0.1") || resolvedUrl.contains("localhost")

        return VStack(alignment: .leading, spacing: 11) {
            HStack(alignment: .top, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 8) {
                        Text(store.t(.pairingHostTitle))
                            .font(.system(size: 13.5, weight: .semibold))
                        if let info {
                            HStack(spacing: 4) {
                                Circle()
                                    .fill(info.tailscaleServeConfigured ? Color.green : Color.orange)
                                    .frame(width: 6.5, height: 6.5)
                                Text(info.tailscaleServeConfigured ? store.t(.pairingTailscaleReady) : store.t(.pairingLoopbackOnly))
                                    .font(.system(size: 10.5, weight: .medium))
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 2.5)
                            .background(
                                Capsule().fill((info.tailscaleServeConfigured ? Color.green : Color.orange).opacity(0.14))
                            )
                            .foregroundStyle(info.tailscaleServeConfigured ? Color.green : Color.orange)
                        }
                    }
                    Text(store.t(.pairingHostSubtitle))
                        .font(.system(size: 11.5))
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer()
                Button {
                    Task {
                        await store.refreshHostPairingData()
                        if let rec = store.hostPairingInfo?.recommendedUrl, !rec.isEmpty {
                            pairingUrlInput = rec
                        }
                    }
                } label: {
                    if store.isLoadingPairingInfo {
                        ProgressView().controlSize(.small)
                    } else {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 12, weight: .medium))
                    }
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(store.isLoadingPairingInfo)
                .help(store.t(.acpRefreshStatus))
            }

            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Text(store.t(.pairingEndpointLabel))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(.secondary)
                        .frame(width: 102, alignment: .leading)
                    TextField("https://your-mac.ts.net:\(port)", text: $pairingUrlInput)
                        .textFieldStyle(.roundedBorder)
                        .font(.system(size: 12, design: .monospaced))
                }

                if let candidates = info?.candidates, candidates.count > 1 {
                    HStack(spacing: 6) {
                        Spacer().frame(width: 102)
                        ForEach(candidates) { cand in
                            let selected = pairingUrlInput == cand.url
                            Button {
                                pairingUrlInput = cand.url
                            } label: {
                                Text(candidateBadgeTitle(cand))
                                    .font(.system(size: 10.5, weight: selected ? .semibold : .regular))
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 2.5)
                                    .background(
                                        Capsule().fill(selected ? AgyTheme.accent(colorScheme).opacity(0.18) : Color.primary.opacity(0.06))
                                    )
                                    .foregroundStyle(selected ? AgyTheme.accent(colorScheme) : .secondary)
                            }
                            .buttonStyle(.plain)
                        }
                        Spacer()
                    }
                }

                HStack(spacing: 8) {
                    Text(store.t(.pairingDeviceLabel))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(.secondary)
                        .frame(width: 102, alignment: .leading)
                    TextField(store.t(.pairingDevicePlaceholder), text: $pairingDeviceLabel)
                        .textFieldStyle(.roundedBorder)
                        .font(.system(size: 12))

                    Button {
                        Task {
                            let targetUrl = resolvedUrl.isEmpty ? info?.recommendedUrl : resolvedUrl
                            await store.generateHostPairingCode(
                                url: targetUrl,
                                label: pairingDeviceLabel.isEmpty ? nil : pairingDeviceLabel
                            )
                        }
                    } label: {
                        HStack(spacing: 5) {
                            if store.isGeneratingPairingCode {
                                ProgressView().controlSize(.mini)
                            } else {
                                Image(systemName: "qrcode.viewfinder")
                            }
                            Text(store.activePairingCode == nil ? store.t(.pairingGenerateBtn) : store.t(.pairingRegenerateBtn))
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.regular)
                    .disabled(store.isGeneratingPairingCode)
                }
            }

            if info?.tailscaleServeConfigured == false {
                VStack(alignment: .leading, spacing: 5) {
                    Text(store.t(.pairingTailscaleCommandHint))
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                    HStack(spacing: 8) {
                        Text(tailscaleCmd)
                            .font(.system(size: 11, design: .monospaced))
                            .textSelection(.enabled)
                            .lineLimit(1)
                            .truncationMode(.middle)
                        Spacer()
                        Button {
                            copyToPasteboard(tailscaleCmd, key: "tailscale_cmd")
                        } label: {
                            Label(
                                copiedField == "tailscale_cmd" ? store.t(.copied) : store.t(.copy),
                                systemImage: copiedField == "tailscale_cmd" ? "checkmark" : "doc.on.doc"
                            )
                            .font(.system(size: 10.5, weight: .medium))
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.mini)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 6)
                    .background(
                        RoundedRectangle(cornerRadius: 7, style: .continuous)
                            .fill(Color.orange.opacity(0.08))
                    )
                }
            }

            if isLoopbackTarget && !resolvedUrl.isEmpty {
                Label(store.t(.pairingLocalhostWarning), systemImage: "exclamationmark.triangle.fill")
                    .font(.system(size: 11))
                    .foregroundStyle(.orange)
                    .fixedSize(horizontal: false, vertical: true)
            }

            if let err = store.pairingError, !err.isEmpty {
                Label(err, systemImage: "xmark.octagon.fill")
                    .font(.system(size: 11.5))
                    .foregroundStyle(.red)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: 11, style: .continuous)
                .fill(Color.primary.opacity(colorScheme == .dark ? 0.05 : 0.035))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 11, style: .continuous)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.7)
        )
    }

    private func activePairingCodeCard(_ credential: PairingCodeResponse) -> some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let remaining = credential.expiresAtDate.map { Int($0.timeIntervalSince(context.date).rounded(.down)) } ?? 0
            let isExpired = remaining <= 0

            HStack(alignment: .top, spacing: 16) {
                // Crisp Native CoreImage QR Code
                Group {
                    if let qrImg = QRCodeRenderer.makeNSImage(from: credential.uri, scale: 10) {
                        Image(nsImage: qrImg)
                            .interpolation(.none)
                            .resizable()
                            .scaledToFit()
                            .padding(8)
                            .frame(width: 138, height: 138)
                            .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.white))
                            .overlay(
                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                    .strokeBorder(Color.black.opacity(0.1), lineWidth: 0.7)
                            )
                            .opacity(isExpired ? 0.32 : 1.0)
                    } else {
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .fill(Color.primary.opacity(0.06))
                            .frame(width: 138, height: 138)
                            .overlay {
                                Image(systemName: "qrcode")
                                    .font(.system(size: 36))
                                    .foregroundStyle(.secondary)
                            }
                    }
                }

                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        Text(credential.code)
                            .font(.system(size: 20, weight: .bold, design: .monospaced))
                            .foregroundStyle(isExpired ? .secondary : .primary)
                            .textSelection(.enabled)
                        Spacer()
                        countdownPill(remaining: remaining, isExpired: isExpired)
                    }

                    Text(credential.url)
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                        .textSelection(.enabled)

                    Text(credential.uri)
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                        .truncationMode(.middle)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(
                            RoundedRectangle(cornerRadius: 7, style: .continuous)
                                .fill(Color.primary.opacity(0.05))
                        )
                        .textSelection(.enabled)

                    HStack(spacing: 8) {
                        Button {
                            copyToPasteboard(credential.code, key: "pair_code")
                        } label: {
                            Label(
                                copiedField == "pair_code" ? store.t(.copied) : store.t(.pairingCopyCode),
                                systemImage: copiedField == "pair_code" ? "checkmark" : "doc.on.doc"
                            )
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(isExpired)

                        Button {
                            copyToPasteboard(credential.uri, key: "pair_uri")
                        } label: {
                            Label(
                                copiedField == "pair_uri" ? store.t(.copied) : store.t(.pairingCopyUri),
                                systemImage: copiedField == "pair_uri" ? "checkmark" : "link"
                            )
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(isExpired)

                        Spacer()
                    }
                }
            }
            .padding(14)
            .background(
                RoundedRectangle(cornerRadius: 11, style: .continuous)
                    .fill(AgyTheme.accent(colorScheme).opacity(colorScheme == .dark ? 0.11 : 0.06))
            )
            .overlay(
                RoundedRectangle(cornerRadius: 11, style: .continuous)
                    .strokeBorder(
                        isExpired ? Color.orange.opacity(0.4) : AgyTheme.accent(colorScheme).opacity(0.28),
                        lineWidth: 0.9
                    )
            )
        }
    }

    private func countdownPill(remaining: Int, isExpired: Bool) -> some View {
        let mm = max(0, remaining) / 60
        let ss = max(0, remaining) % 60
        let timeStr = String(format: "%02d:%02d", mm, ss)
        let label = isExpired
            ? store.t(.pairingExpired)
            : store.t(.pairingExpiresIn, vars: ["time": timeStr])
        let color: Color = isExpired ? .red : (remaining <= 60 ? .orange : .green)

        return HStack(spacing: 4) {
            Image(systemName: isExpired ? "clock.badge.exclamationmark" : "clock")
                .font(.system(size: 10))
            Text(label)
                .font(.system(size: 10.5, weight: .semibold).monospacedDigit())
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(Capsule().fill(color.opacity(0.15)))
        .foregroundStyle(color)
    }

    private var pairedDevicesCard: some View {
        let activeDevices = store.pairedDevices.filter(\.active)
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(store.t(.pairingDevicesTitle))
                    .font(.system(size: 12.5, weight: .semibold))
                Text("\(activeDevices.count)")
                    .font(.system(size: 10.5, weight: .semibold).monospacedDigit())
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 1)
                    .background(Capsule().fill(Color.primary.opacity(0.07)))
                Spacer()
            }

            if activeDevices.isEmpty {
                Text(store.t(.pairingNoDevices))
                    .font(.system(size: 11.5))
                    .foregroundStyle(.secondary)
                    .padding(.vertical, 6)
            } else {
                VStack(spacing: 6) {
                    ForEach(activeDevices) { device in
                        HStack(spacing: 10) {
                            Image(systemName: platformSymbol(for: device.platform))
                                .font(.system(size: 14))
                                .foregroundStyle(AgyTheme.accent(colorScheme))
                                .frame(width: 24)

                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 6) {
                                    Text(device.name)
                                        .font(.system(size: 12.5, weight: .semibold))
                                    Text(device.platform.uppercased())
                                        .font(.system(size: 9.5, weight: .semibold))
                                        .foregroundStyle(.secondary)
                                        .padding(.horizontal, 5)
                                        .padding(.vertical, 1)
                                        .background(Capsule().fill(Color.primary.opacity(0.06)))
                                }
                                Text("\(device.tokenPrefix)… · \(formatDeviceTimestamp(device.lastSeenAt ?? device.createdAt))")
                                    .font(.system(size: 10.5, design: .monospaced))
                                    .foregroundStyle(.secondary)
                            }

                            Spacer()

                            Button(role: .destructive) {
                                Task { await store.revokePairedDevice(id: device.id) }
                            } label: {
                                Text(store.t(.pairingRevokeBtn))
                                    .font(.system(size: 11, weight: .medium))
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                            .tint(.red)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 7)
                        .background(
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .fill(Color.primary.opacity(colorScheme == .dark ? 0.04 : 0.03))
                        )
                    }
                }
            }
        }
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: 11, style: .continuous)
                .fill(Color.primary.opacity(colorScheme == .dark ? 0.05 : 0.035))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 11, style: .continuous)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.7)
        )
    }

    private var nonLocalHostPairingCard: some View {
        VStack(spacing: 14) {
            Image(systemName: store.sidecarOrigin == .remote ? "lock.shield" : "desktopcomputer.trianglebadge.exclamationmark")
                .font(.system(size: 32))
                .foregroundStyle(store.sidecarOrigin == .remote ? Color.purple : Color.secondary)

            Text(
                store.sidecarOrigin == .remote
                    ? store.t(.pairingRemoteOnlyHint, vars: ["name": store.activeProfile?.name ?? store.t(.engineBadgeRemote)])
                    : store.t(.pairingNotConnectedHint)
            )
            .font(.system(size: 12.5))
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
            .frame(maxWidth: 420)

            Button {
                showAddServerSheet = true
            } label: {
                Label(store.t(.addServer), systemImage: "plus.circle")
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.regular)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 44)
        .padding(.horizontal, 20)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(Color.primary.opacity(colorScheme == .dark ? 0.04 : 0.03))
        )
    }

    // MARK: - 3. Servers

    private var serversTab: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Text(store.t(.serverProfiles))
                    .font(.headline)
                Spacer()
                if let urlStr = store.activeProfile?.baseURL, let url = URL(string: urlStr) {
                    Button {
                        NSWorkspace.shared.open(url)
                    } label: {
                        Label(store.t(.openWebConsole), systemImage: "safari")
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
                Button {
                    showAddServerSheet = true
                } label: {
                    Label(store.t(.addServer), systemImage: "plus")
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }

            List {
                ForEach(store.profiles) { profile in
                    HStack(spacing: 10) {
                        Image(systemName: profile.kind == .local ? "desktopcomputer" : "globe")
                            .foregroundStyle(profile.id == store.activeProfileId ? .green : .secondary)
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(profile.name).font(.system(size: 13, weight: .semibold))
                                if profile.id == store.activeProfileId {
                                    Text(store.t(.statusLive))
                                        .font(.caption2.weight(.semibold))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 1)
                                        .background(Capsule().fill(Color.green.opacity(0.16)))
                                        .foregroundStyle(.green)
                                }
                            }
                            Text(profile.baseURL)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        if profile.id != store.activeProfileId {
                            Button(store.t(.connectNow)) {
                                Task { await store.connect(to: profile) }
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }
                        Button(role: .destructive) {
                            Task { await store.removeProfile(profile) }
                        } label: {
                            Image(systemName: "trash")
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(.red)
                    }
                    .padding(.vertical, 3)
                }
            }
            .listStyle(.inset(alternatesRowBackgrounds: true))

            if store.isLocalHostConnected {
                HStack {
                    Text(activeEngineSummaryText)
                        .font(.system(size: 11.5))
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button {
                        Task { await store.restartSidecar() }
                    } label: {
                        Label(store.t(.acpRestartSidecar), systemImage: "bolt.horizontal.circle")
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
            }
        }
    }

    // MARK: - 4. General (Shortcuts, Notifications, Cache)

    private var generalTab: some View {
        Form {
            Section(store.t(.settingsShortcuts)) {
                Picker(store.t(.hotkeyLabel), selection: $store.hotkeyPreset) {
                    Text(store.t(.hotkeyOptionSpace)).tag(HotkeyPreset.optionSpace)
                    Text(store.t(.hotkeyCmdShiftA)).tag(HotkeyPreset.commandShiftA)
                    Text(store.t(.hotkeyDisabled)).tag(HotkeyPreset.disabled)
                }
                Text(store.t(.hotkeyHint))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Section(store.t(.settingsNotifications)) {
                Toggle(store.t(.notifEnable), isOn: $store.notificationsEnabled)
                Toggle(store.t(.notifSound), isOn: $store.notificationSoundEnabled)
                Toggle(store.t(.notifDockBadge), isOn: $store.dockBadgeEnabled)
            }

            Section(store.t(.settingsCache)) {
                Button(role: .destructive) {
                    Task {
                        AuthenticatedImageCache.shared.clear()
                        await store.clearLocalCache()
                    }
                } label: {
                    Label(store.t(.clearLocalCache), systemImage: "internaldrive")
                }
            }
        }
        .formStyle(.grouped)
    }

    // MARK: - 5. About & Versions

    private var aboutTab: some View {
        let clientVersion = Self.clientAppVersion
        let sidecarVersion = store.serverHealth?.version.map { "v\($0)" } ?? "—"
        let protocolVersion = store.serverHealth?.protocolVersion.map { "v\($0)" } ?? "—"
        let arch = Self.cpuArchitectureLabel

        return ScrollView {
            VStack(spacing: 16) {
                VStack(spacing: 8) {
                    AgyBrandMarkView(size: 56)
                    Text(store.t(.appName))
                        .font(.system(size: 18, weight: .bold))
                    Text(store.t(.aboutSubtitle))
                        .font(.system(size: 12))
                        .foregroundStyle(.secondary)
                }
                .padding(.top, 8)

                VStack(spacing: 0) {
                    aboutInfoRow(store.t(.aboutAppVersion), value: "v\(clientVersion)", monospaced: true)
                    Divider().padding(.horizontal, 12)
                    aboutInfoRow(store.t(.aboutEngineVersion), value: sidecarVersion, monospaced: true)
                    Divider().padding(.horizontal, 12)
                    aboutInfoRow(store.t(.aboutEngineMode), value: activeEngineSummaryText, valueColor: activeEngineTint)
                    Divider().padding(.horizontal, 12)
                    aboutInfoRow(store.t(.aboutProtocolVersion), value: protocolVersion, monospaced: true)
                    Divider().padding(.horizontal, 12)
                    aboutInfoRow(store.t(.aboutArchitecture), value: arch)
                    if let acpBin = store.serverHealth?.acpBin, !acpBin.isEmpty {
                        Divider().padding(.horizontal, 12)
                        aboutInfoRow(store.t(.aboutAcpCli), value: acpBin, monospaced: true)
                    }
                }
                .background(
                    RoundedRectangle(cornerRadius: 11, style: .continuous)
                        .fill(Color.primary.opacity(colorScheme == .dark ? 0.05 : 0.035))
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 11, style: .continuous)
                        .strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.7)
                )

                HStack(spacing: 10) {
                    Button {
                        let diag = buildDiagnosticsText(
                            clientVersion: clientVersion,
                            sidecarVersion: sidecarVersion,
                            protocolVersion: protocolVersion,
                            arch: arch
                        )
                        copyToPasteboard(diag, key: "about_diag")
                        store.showToast(store.t(.aboutDiagnosticsCopied))
                    } label: {
                        Label(
                            copiedField == "about_diag" ? store.t(.copied) : store.t(.aboutCopyDiagnostics),
                            systemImage: copiedField == "about_diag" ? "checkmark" : "doc.on.clipboard"
                        )
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.regular)

                    if let repoUrl = URL(string: "https://github.com/JerryXiong/agy-bot") {
                        Button {
                            NSWorkspace.shared.open(repoUrl)
                        } label: {
                            Label("GitHub", systemImage: "arrow.up.right.square")
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.regular)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 12)
        }
    }

    private func aboutInfoRow(
        _ label: String,
        value: String,
        valueColor: Color = .primary,
        monospaced: Bool = false
    ) -> some View {
        HStack {
            Text(label)
                .font(.system(size: 12))
                .foregroundStyle(.secondary)
            Spacer(minLength: 12)
            Text(value)
                .font(monospaced ? .system(size: 12, weight: .medium, design: .monospaced) : .system(size: 12, weight: .medium))
                .foregroundStyle(valueColor)
                .lineLimit(1)
                .truncationMode(.middle)
                .textSelection(.enabled)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 9)
    }

    // MARK: - Helpers

    private var activeEngineSummaryText: String {
        let portSuffix = store.activePort.map { " :\($0)" } ?? ""
        switch store.sidecarOrigin {
        case .managedBuiltIn:
            return "\(store.t(.engineBadgeBuiltIn))\(portSuffix)"
        case .externalPlugin:
            return "\(store.t(.engineBadgePlugin))\(portSuffix)"
        case .remote:
            let host = store.activeProfile?.name ?? store.t(.engineBadgeRemote)
            return "\(store.t(.engineBadgeRemote)) (\(host))"
        case .unknown:
            return store.t(.statusOffline)
        }
    }

    private var activeEngineTint: Color {
        switch store.sidecarOrigin {
        case .managedBuiltIn: return AgyTheme.accent(colorScheme)
        case .externalPlugin: return .green
        case .remote: return .purple
        case .unknown: return .secondary
        }
    }

    private func candidateBadgeTitle(_ candidate: PairingCandidate) -> String {
        switch candidate.source {
        case "tailscale_serve": return "Tailscale HTTPS"
        case "tailscale_dns": return "Tailscale DNS"
        case "loopback": return "Localhost"
        default: return candidate.source
        }
    }

    private func platformSymbol(for platform: String) -> String {
        let p = platform.lowercased()
        if p.contains("ios") || p.contains("iphone") { return "iphone" }
        if p.contains("ipad") { return "ipad" }
        if p.contains("mac") { return "laptopcomputer" }
        if p.contains("web") || p.contains("pwa") { return "globe" }
        return "terminal"
    }

    private func formatDeviceTimestamp(_ raw: String) -> String {
        let withFrac = ISO8601DateFormatter()
        withFrac.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        guard let date = withFrac.date(from: raw) ?? plain.date(from: raw) else {
            return String(raw.prefix(16))
        }
        let fmt = DateFormatter()
        fmt.dateFormat = "MM-dd HH:mm"
        return fmt.string(from: date)
    }

    private func copyToPasteboard(_ text: String, key: String) {
        let pb = NSPasteboard.general
        pb.clearContents()
        pb.setString(text, forType: .string)
        copiedField = key
        copyFeedbackTask?.cancel()
        copyFeedbackTask = Task {
            try? await Task.sleep(nanoseconds: 1_800_000_000)
            if !Task.isCancelled && copiedField == key {
                copiedField = nil
            }
        }
    }

    private func buildDiagnosticsText(
        clientVersion: String,
        sidecarVersion: String,
        protocolVersion: String,
        arch: String
    ) -> String {
        var lines = [
            "Agy Bot Diagnostics",
            "- macOS Client: v\(clientVersion) (\(arch))",
            "- Sidecar Engine: \(sidecarVersion)",
            "- Mode: \(activeEngineSummaryText)",
            "- Protocol: \(protocolVersion)",
        ]
        if let url = store.activeProfile?.baseURL {
            lines.append("- Endpoint: \(url)")
        }
        if let acpBin = store.serverHealth?.acpBin, !acpBin.isEmpty {
            lines.append("- ACP CLI: \(acpBin)")
        }
        return lines.joined(separator: "\n")
    }

    private static var clientAppVersion: String {
        let ver = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
        let trimmed = (ver ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "0.3.2" : trimmed
    }

    private static var cpuArchitectureLabel: String {
        #if arch(arm64)
        return "Apple Silicon (arm64)"
        #elseif arch(x86_64)
        return "Intel (x86_64)"
        #else
        return "Unknown"
        #endif
    }
}

private enum QRCodeRenderer {
    private static let context = CIContext()

    static func makeNSImage(from string: String, scale: CGFloat = 10) -> NSImage? {
        guard !string.isEmpty else { return nil }
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(string.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage else { return nil }
        let transformed = output.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        guard let cgImage = context.createCGImage(transformed, from: transformed.extent) else { return nil }
        return NSImage(cgImage: cgImage, size: NSSize(width: transformed.extent.width, height: transformed.extent.height))
    }
}
