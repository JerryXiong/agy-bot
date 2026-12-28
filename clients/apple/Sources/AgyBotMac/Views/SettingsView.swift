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
    @State private var editingProviderSheet: ProviderEditorMode?
    @State private var acpProxyMode = "auto"
    @State private var acpProxyCustomUrl = ""
    @State private var didSeedEngineForm = false
    @State private var copiedField: String?
    @State private var copyFeedbackTask: Task<Void, Never>?

    private enum ProviderEditorMode: Identifiable {
        case create
        case edit(ModelProviderConfig)

        var id: String {
            switch self {
            case .create: return "create"
            case .edit(let p): return "edit_\(p.id)"
            }
        }
    }

    var body: some View {
        TabView(selection: $store.settingsTab) {
            appearanceTab
                .tabItem { Label(store.t(.settingsAppearance), systemImage: "paintbrush") }
                .tag(SettingsTab.appearance)

            modelsTab
                .tabItem { Label(store.t(.settingsModels), systemImage: "cpu") }
                .tag(SettingsTab.models)

            ScheduledJobsView(store: store)
                .tabItem { Label(store.t(.settingsJobs), systemImage: "clock.badge.checkmark") }
                .tag(SettingsTab.jobs)

            GrokImportView(store: store)
                .tabItem { Label(store.t(.settingsImport), systemImage: "square.and.arrow.down") }
                .tag(SettingsTab.importBots)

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
        .sheet(item: $editingProviderSheet) { mode in
            ModelProviderEditorSheet(
                store: store,
                existing: {
                    if case .edit(let p) = mode { return p }
                    return nil
                }()
            )
        }
        .onChange(of: store.hostPairingInfo?.recommendedUrl) { _, newUrl in
            if pairingUrlInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
               let newUrl, !newUrl.isEmpty {
                pairingUrlInput = newUrl
            }
        }
        .onChange(of: store.acpProxyState) { _, _ in
            syncProxyFormFromStore(force: !didSeedEngineForm)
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

    // MARK: - 2. Models & Engines (Official ACP Gemini/Claude + OpenAI-Compatible Local/Custom)

    private var modelsTab: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if store.currentAPIClient() == nil {
                    VStack(spacing: 12) {
                        Image(systemName: "cpu")
                            .font(.system(size: 30))
                            .foregroundStyle(.secondary)
                        Text(store.t(.modelsOfflineHint))
                            .font(.system(size: 12.5))
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 48)
                } else {
                    acpGeminiEngineCard
                    openAiCompatibleEngineCard
                }
            }
            .padding(.vertical, 4)
            .padding(.horizontal, 2)
        }
        .task(id: store.activeProfileId) {
            didSeedEngineForm = false
            await store.refreshEngineSettings()
            syncProxyFormFromStore(force: true)
            didSeedEngineForm = true
        }
    }

    private var acpGeminiEngineCard: some View {
        let health = store.serverHealth
        let conn = health?.acpConnection
        let proxy = store.acpProxyState ?? health?.acpProxy
        let isConnected = conn?.connected == true
        let isAvail = health?.acpAvailable ?? store.acpAvailable
        let proxyBad = (proxy?.effectiveUrl?.isEmpty == false) && (proxy?.reachable == false)

        let badgeColor: Color = !isAvail ? .red : (proxyBad ? .orange : (isConnected ? .green : .teal))
        let badgeLabel: String = {
            if !isAvail { return store.t(.modelsAcpUnavailable) }
            if proxyBad { return store.t(.acpProxyIssue) }
            if isConnected {
                return conn?.pid.map { "\(store.t(.modelsAcpConnected)) (PID \($0))" } ?? store.t(.modelsAcpConnected)
            }
            return store.t(.modelsAcpReady)
        }()

        let cloudModelCount = store.acpModels.isEmpty
            ? AcpModelCatalog.groups.reduce(0) { $0 + $1.options.count }
            : store.acpModels.count

        let savedProxyMode = proxy?.mode ?? "auto"
        let savedCustomUrl = proxy?.customUrl ?? ""
        let proxyDirty = acpProxyMode != savedProxyMode || (acpProxyMode == "custom" && acpProxyCustomUrl.trimmingCharacters(in: .whitespacesAndNewlines) != savedCustomUrl)

        return VStack(alignment: .leading, spacing: 11) {
            HStack(alignment: .top, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 8) {
                        Text(store.t(.modelsAcpTitle))
                            .font(.system(size: 13.5, weight: .semibold))
                        HStack(spacing: 4) {
                            Circle()
                                .fill(badgeColor)
                                .frame(width: 6.5, height: 6.5)
                            Text(badgeLabel)
                                .font(.system(size: 10.5, weight: .medium))
                        }
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2.5)
                        .background(Capsule().fill(badgeColor.opacity(0.14)))
                        .foregroundStyle(badgeColor)
                    }
                    Text(store.t(.modelsAcpSubtitle))
                        .font(.system(size: 11.5))
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer()
                Button {
                    Task {
                        await store.refreshEngineSettings()
                        syncProxyFormFromStore(force: false)
                    }
                } label: {
                    if store.isRefreshingEngineSettings {
                        ProgressView().controlSize(.small)
                    } else {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 12, weight: .medium))
                    }
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(store.isRefreshingEngineSettings)
                .help(store.t(.acpRefreshStatus))
            }

            HStack(spacing: 12) {
                if let acpBin = health?.acpBin, !acpBin.isEmpty {
                    Label(acpBin, systemImage: "terminal")
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                Spacer()
                if isAvail {
                    Text(store.t(.modelsAcpModelsCount, vars: ["n": "\(cloudModelCount)"]))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                }
            }

            Divider().opacity(0.5)

            VStack(alignment: .leading, spacing: 7) {
                HStack(spacing: 8) {
                    Text(store.t(.modelsProxyModeLabel))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(.secondary)
                        .frame(width: 96, alignment: .leading)

                    Picker("", selection: $acpProxyMode) {
                        Text(store.t(.modelsProxyAuto)).tag("auto")
                        Text(store.t(.modelsProxyDirect)).tag("direct")
                        Text(store.t(.modelsProxyCustom)).tag("custom")
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .frame(maxWidth: 240)

                    Spacer()

                    if proxyDirty {
                        Button {
                            Task {
                                _ = await store.saveAcpProxySettings(
                                    mode: acpProxyMode,
                                    customUrl: acpProxyMode == "custom" ? acpProxyCustomUrl : nil
                                )
                            }
                        } label: {
                            if store.isSavingAcpProxy {
                                ProgressView().controlSize(.mini)
                            } else {
                                Text(store.t(.modelsProxySaveBtn))
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(store.isSavingAcpProxy)
                    }
                }

                if acpProxyMode == "custom" {
                    HStack(spacing: 8) {
                        Text(store.t(.modelsProxyUrlLabel))
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundStyle(.secondary)
                            .frame(width: 96, alignment: .leading)
                        TextField("http://127.0.0.1:10808", text: $acpProxyCustomUrl)
                            .textFieldStyle(.roundedBorder)
                            .font(.system(size: 12, design: .monospaced))
                    }
                } else if let eff = proxy?.effectiveUrl, !eff.isEmpty {
                    HStack(spacing: 6) {
                        Spacer().frame(width: 96)
                        Circle()
                            .fill(proxy?.reachable != false ? Color.green : Color.orange)
                            .frame(width: 6, height: 6)
                        Text("\(eff) · \(proxy?.reachable != false ? "OK" : "Unreachable")")
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(.secondary)
                    }
                }

                if let err = store.acpProxyError, !err.isEmpty {
                    Label(err, systemImage: "xmark.octagon.fill")
                        .font(.system(size: 11))
                        .foregroundStyle(.red)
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

    private var openAiCompatibleEngineCard: some View {
        VStack(alignment: .leading, spacing: 11) {
            HStack(alignment: .center, spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(store.t(.modelsGroupsTitle))
                        .font(.system(size: 13.5, weight: .semibold))
                    Text(store.t(.modelsOpenAiSubtitle))
                        .font(.system(size: 11.5))
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer()
                Button {
                    editingProviderSheet = .create
                } label: {
                    Label(store.t(.modelsAddGroupBtn), systemImage: "plus")
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }

            if store.modelProviders.isEmpty {
                HStack {
                    Spacer()
                    Button {
                        editingProviderSheet = .create
                    } label: {
                        Label(store.t(.modelsAddGroupBtn), systemImage: "plus.circle")
                    }
                    .buttonStyle(.bordered)
                    Spacer()
                }
                .padding(.vertical, 12)
            } else {
                VStack(spacing: 10) {
                    ForEach(store.modelProviders) { provider in
                        modelProviderGroupRow(provider)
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

    private func modelProviderGroupRow(_ provider: ModelProviderConfig) -> some View {
        let probe = store.providerProbes[provider.id]
        let models = probe?.models ?? store.localModels.filter { ($0.providerId ?? "default") == provider.id }
        let isConnected = (probe?.ok == true) || !models.isEmpty
        let badgeColor: Color = !provider.enabled
            ? .secondary
            : (isConnected ? .green : ((probe?.error != nil) ? .orange : .secondary))
        let badgeText: String = {
            if !provider.enabled { return store.t(.hotkeyDisabled) }
            if isConnected { return store.t(.modelsOpenAiConnected, vars: ["n": "\(models.count)"]) }
            return store.t(.modelsOpenAiDisconnected)
        }()

        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 7) {
                        Text(provider.name)
                            .font(.system(size: 13, weight: .semibold))
                        Text(provider.preset.uppercased())
                            .font(.system(size: 9.5, weight: .semibold))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1.5)
                            .background(Capsule().fill(Color.primary.opacity(0.07)))
                        HStack(spacing: 4) {
                            Circle()
                                .fill(badgeColor)
                                .frame(width: 6, height: 6)
                            Text(badgeText)
                                .font(.system(size: 10.5, weight: .medium))
                        }
                        .padding(.horizontal, 7)
                        .padding(.vertical, 2)
                        .background(Capsule().fill(badgeColor.opacity(0.14)))
                        .foregroundStyle(badgeColor)
                    }

                    HStack(spacing: 8) {
                        Text(provider.baseUrl)
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .truncationMode(.middle)
                        if provider.hasApiKey {
                            Text("Key: \(provider.apiKeyMasked)")
                                .font(.system(size: 10.5, design: .monospaced))
                                .foregroundStyle(.tertiary)
                        }
                    }
                }

                Spacer(minLength: 6)

                Button {
                    editingProviderSheet = .edit(provider)
                } label: {
                    Image(systemName: "slider.horizontal.3")
                        .font(.system(size: 11.5, weight: .medium))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .help(store.t(.modelsEditGroupTitle))

                if store.modelProviders.count > 1 {
                    Button(role: .destructive) {
                        Task { _ = await store.deleteModelProvider(id: provider.id) }
                    } label: {
                        Image(systemName: "trash")
                            .font(.system(size: 11.5))
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(.red)
                    .disabled(store.isMutatingProvider)
                    .help(store.t(.delete))
                }
            }

            if let err = probe?.error, !err.isEmpty, !isConnected {
                Label(err, systemImage: "exclamationmark.triangle.fill")
                    .font(.system(size: 11))
                    .foregroundStyle(.orange)
                    .lineLimit(2)
            }

            if !models.isEmpty {
                FlowLayout(spacing: 6) {
                    ForEach(models) { model in
                        HStack(spacing: 4) {
                            Text(model.displayName)
                                .font(.system(size: 10.5, design: .monospaced))
                                .lineLimit(1)
                            if let ctxLen = model.maxModelLen, ctxLen >= 2048 {
                                Text(ContextUsageInfo.formatTokens(ctxLen))
                                    .font(.system(size: 9.5, weight: .semibold, design: .monospaced))
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .background(
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .fill(Color.green.opacity(colorScheme == .dark ? 0.14 : 0.1))
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .strokeBorder(Color.green.opacity(0.28), lineWidth: 0.6)
                        )
                    }
                }
            }
        }
        .padding(11)
        .background(
            RoundedRectangle(cornerRadius: 9, style: .continuous)
                .fill(AgyTheme.canvasBackground(colorScheme).opacity(colorScheme == .dark ? 0.45 : 0.72))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 9, style: .continuous)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.7)
        )
    }

    private func syncProxyFormFromStore(force: Bool) {
        guard let proxy = store.acpProxyState ?? store.serverHealth?.acpProxy else { return }
        if force {
            acpProxyMode = proxy.mode ?? "auto"
            acpProxyCustomUrl = proxy.customUrl ?? ""
        }
    }

    // MARK: - 3. Pairing (Host QR / 12-Char Code / Paired Devices)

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

            Section(store.t(.settingsVoiceInput)) {
                Picker(store.t(.voiceLocaleLabel), selection: $store.speechLocale) {
                    ForEach(SpeechLocale.allCases) { loc in
                        Text(loc == .auto ? "\(store.t(.voiceLocaleAuto)) (\(loc.shortBadge(uiLanguage: store.language)))" : loc.nativeDisplayName)
                            .tag(loc)
                    }
                }
                Text(store.t(.voiceLocaleHint))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Section(store.t(.settingsNotifications)) {
                Toggle(store.t(.notifEnable), isOn: $store.notificationsEnabled)
                Toggle(store.t(.notifSound), isOn: $store.notificationSoundEnabled)
                Toggle(store.t(.notifDockBadge), isOn: $store.dockBadgeEnabled)
            }

            Section(store.t(.settingsAutoGrants)) {
                if store.currentAPIClient() == nil {
                    Text(store.t(.modelsOfflineHint))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                } else if !store.permissionGrantsSupported {
                    Text(store.t(.permGrantsUnsupported))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                } else if store.permissionGrants.isEmpty {
                    Text(store.t(.permGrantsEmpty))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(store.permissionGrants) { grant in
                        HStack(alignment: .center, spacing: 10) {
                            VStack(alignment: .leading, spacing: 3) {
                                HStack(spacing: 6) {
                                    Text(grant.displayLabel)
                                        .font(.system(size: 12.5, weight: .semibold))
                                    Text(grant.scope == "thread" ? store.t(.permGrantScopeThread) : store.t(.permGrantScopeGlobal))
                                        .font(.system(size: 10, weight: .semibold))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 1)
                                        .background(Capsule().fill(AgyTheme.accent(colorScheme).opacity(0.14)))
                                        .foregroundStyle(AgyTheme.accent(colorScheme))
                                }
                                Text(grant.signature)
                                    .font(.system(size: 11, design: .monospaced))
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                                    .truncationMode(.middle)
                                if !grant.sampleDetail.isEmpty {
                                    Text(grant.sampleDetail)
                                        .font(.system(size: 10.5, design: .monospaced))
                                        .foregroundStyle(.tertiary)
                                        .lineLimit(1)
                                        .truncationMode(.tail)
                                }
                                Text(store.t(.permGrantHits, vars: ["n": "\(grant.hitCount)"]))
                                    .font(.system(size: 10.5))
                                    .foregroundStyle(.secondary)
                            }
                            Spacer(minLength: 8)
                            Button(role: .destructive) {
                                Task { await store.deletePermissionGrant(id: grant.id) }
                            } label: {
                                Text(store.t(.permGrantRevoke))
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }
                        .padding(.vertical, 2)
                    }

                    Button(role: .destructive) {
                        Task { await store.clearPermissionGrants() }
                    } label: {
                        Label(store.t(.permGrantsClearAll), systemImage: "trash")
                    }
                }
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
        .task(id: store.activeProfileId) {
            await store.refreshPermissionGrants()
        }
    }

    // MARK: - 5. About & Versions

    private var aboutTab: some View {
        let clientVersion = AppBuildInfo.displayVersion(fallbackServerVersion: store.serverHealth?.version)
        let clientBuiltAt = AppBuildInfo.buildTime
        let sidecarVersion = store.serverHealth?.formattedVersion ?? "—"
        let protocolVersion = store.serverHealth?.protocolVersion.map { "v\($0)" } ?? "—"
        let arch = Self.cpuArchitectureLabel

        return ScrollView {
            VStack(spacing: 16) {
                VStack(spacing: 8) {
                    AgyBrandMarkView(size: 56)
                    Text(store.t(.appName))
                        .font(.system(size: 18, weight: .bold))
                    Text(clientVersion)
                        .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 3)
                        .background(Capsule().fill(Color.primary.opacity(0.06)))
                        .textSelection(.enabled)
                    Text(store.t(.aboutSubtitle))
                        .font(.system(size: 12))
                        .foregroundStyle(.secondary)
                }
                .padding(.top, 8)

                VStack(spacing: 0) {
                    aboutInfoRow(store.t(.aboutAppVersion), value: clientVersion, monospaced: true)
                    if let clientBuiltAt {
                        Divider().padding(.horizontal, 12)
                        aboutInfoRow(store.t(.aboutBuildTime), value: clientBuiltAt, monospaced: true)
                    }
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
            "- macOS Client: \(clientVersion) (\(arch))",
        ]
        if let builtAt = AppBuildInfo.buildTime {
            lines.append("- Built: \(builtAt)")
        }
        lines.append(contentsOf: [
            "- Sidecar Engine: \(sidecarVersion)",
            "- Mode: \(activeEngineSummaryText)",
            "- Protocol: \(protocolVersion)",
        ])
        if let url = store.activeProfile?.baseURL {
            lines.append("- Endpoint: \(url)")
        }
        if let acpBin = store.serverHealth?.acpBin, !acpBin.isEmpty {
            lines.append("- ACP CLI: \(acpBin)")
        }
        return lines.joined(separator: "\n")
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

private struct ModelProviderEditorSheet: View {
    @Bindable var store: AppStore
    let existing: ModelProviderConfig?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme

    @State private var name: String = ""
    @State private var preset: String = "omlx"
    @State private var baseUrl: String = "http://127.0.0.1:8000"
    @State private var apiKeyInput: String = ""
    @State private var clearApiKey: Bool = false
    @State private var manualModelsText: String = ""
    @State private var probeError: String?
    @State private var didInit = false

    private var presets: [LocalLlmPresetInfo] {
        if !store.providerPresets.isEmpty { return store.providerPresets }
        return [
            LocalLlmPresetInfo(id: "omlx", label: "oMLX", defaultUrl: "http://127.0.0.1:8000"),
            LocalLlmPresetInfo(id: "lmstudio", label: "LM Studio", defaultUrl: "http://127.0.0.1:1234"),
            LocalLlmPresetInfo(id: "ollama", label: "Ollama", defaultUrl: "http://127.0.0.1:11434"),
            LocalLlmPresetInfo(id: "deepseek", label: "DeepSeek", defaultUrl: "https://api.deepseek.com"),
            LocalLlmPresetInfo(id: "openrouter", label: "OpenRouter", defaultUrl: "https://openrouter.ai/api"),
            LocalLlmPresetInfo(id: "openai", label: "OpenAI", defaultUrl: "https://api.openai.com"),
            LocalLlmPresetInfo(id: "custom", label: "Custom OpenAI API", defaultUrl: "http://127.0.0.1:8000"),
        ]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(existing == nil ? store.t(.modelsNewGroupTitle) : store.t(.modelsEditGroupTitle))
                    .font(.headline)
                Spacer()
                Button(store.t(.close)) { dismiss() }
                    .buttonStyle(.plain)
                    .foregroundStyle(.secondary)
            }

            VStack(alignment: .leading, spacing: 10) {
                Text(store.t(.modelsPresetLabel))
                    .font(.system(size: 11.5, weight: .medium))
                    .foregroundStyle(.secondary)

                FlowLayout(spacing: 6) {
                    ForEach(presets) { p in
                        let selected = preset == p.id
                        Button {
                            let defaultUrls = Set(presets.map(\.defaultUrl))
                            let defaultLabels = Set(presets.map(\.label))
                            let trimmedUrl = baseUrl.trimmingCharacters(in: .whitespacesAndNewlines)
                            let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
                            preset = p.id
                            if p.id != "custom" && (trimmedUrl.isEmpty || defaultUrls.contains(trimmedUrl)) {
                                baseUrl = p.defaultUrl
                            }
                            if trimmedName.isEmpty || defaultLabels.contains(trimmedName) {
                                name = p.label
                            }
                        } label: {
                            Text(p.label)
                                .font(.system(size: 11.5, weight: selected ? .semibold : .regular))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 4.5)
                                .background(
                                    Capsule().fill(selected ? AgyTheme.accent(colorScheme).opacity(0.18) : Color.primary.opacity(0.06))
                                )
                                .foregroundStyle(selected ? AgyTheme.accent(colorScheme) : .primary)
                        }
                        .buttonStyle(.plain)
                    }
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text(store.t(.modelsGroupNameLabel))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(.secondary)
                    TextField(store.t(.modelsGroupNamePlaceholder), text: $name)
                        .textFieldStyle(.roundedBorder)
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text(store.t(.modelsBaseUrlLabel))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(.secondary)
                    TextField(store.t(.modelsBaseUrlPlaceholder), text: $baseUrl)
                        .textFieldStyle(.roundedBorder)
                        .font(.system(size: 12, design: .monospaced))
                }

                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(store.t(.modelsApiKeyLabel))
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundStyle(.secondary)
                        Spacer()
                        if let existing, existing.hasApiKey, !clearApiKey {
                            Button(store.t(.modelsClearApiKey)) {
                                clearApiKey = true
                                apiKeyInput = ""
                            }
                            .buttonStyle(.plain)
                            .font(.system(size: 11))
                            .foregroundStyle(.red)
                        }
                    }
                    SecureField(
                        (existing?.hasApiKey == true && !clearApiKey)
                            ? store.t(.modelsApiKeySavedBadge, vars: ["masked": existing?.apiKeyMasked ?? "••••"])
                            : store.t(.modelsApiKeyPlaceholder),
                        text: $apiKeyInput
                    )
                    .textFieldStyle(.roundedBorder)
                    .font(.system(size: 12, design: .monospaced))
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text(store.t(.modelsManualModelsLabel))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(.secondary)
                    TextField(store.t(.modelsManualModelsPlaceholder), text: $manualModelsText)
                        .textFieldStyle(.roundedBorder)
                        .font(.system(size: 11.5, design: .monospaced))
                }
            }

            if let probeError, !probeError.isEmpty {
                Label(probeError, systemImage: "exclamationmark.triangle.fill")
                    .font(.system(size: 11.5))
                    .foregroundStyle(.orange)
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack {
                Spacer()
                Button(store.t(.cancel)) { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button {
                    Task { await save() }
                } label: {
                    HStack(spacing: 5) {
                        if store.isMutatingProvider {
                            ProgressView().controlSize(.mini)
                        }
                        Text(store.t(.modelsSaveAndTestBtn))
                    }
                }
                .buttonStyle(.borderedProminent)
                .keyboardShortcut(.defaultAction)
                .disabled(store.isMutatingProvider || baseUrl.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 480)
        .onAppear {
            guard !didInit else { return }
            didInit = true
            if let existing {
                name = existing.name
                preset = existing.preset
                baseUrl = existing.baseUrl
                manualModelsText = existing.manualModels.joined(separator: ", ")
            } else {
                preset = "ollama"
                name = "Ollama"
                baseUrl = "http://127.0.0.1:11434"
            }
        }
    }

    private func save() async {
        probeError = nil
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanUrl = baseUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanKey = apiKeyInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let manual = manualModelsText
            .split(whereSeparator: { $0 == "," || $0 == "\n" })
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }

        let result: ModelProviderMutationResponse?
        if let existing {
            result = await store.updateModelProvider(
                id: existing.id,
                name: cleanName.isEmpty ? existing.name : cleanName,
                preset: preset,
                baseUrl: cleanUrl,
                apiKey: cleanKey.isEmpty ? nil : cleanKey,
                clearApiKey: clearApiKey,
                enabled: existing.enabled,
                manualModels: manual
            )
        } else {
            result = await store.createModelProvider(
                name: cleanName.isEmpty ? preset.uppercased() : cleanName,
                preset: preset,
                baseUrl: cleanUrl,
                apiKey: cleanKey.isEmpty ? nil : cleanKey,
                manualModels: manual
            )
        }

        if let res = result {
            if let probe = res.probe, !probe.ok {
                probeError = probe.error ?? store.t(.modelsEndpointUnreachable)
            } else {
                dismiss()
            }
        }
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
