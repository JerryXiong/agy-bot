import SwiftUI
import AppKit
import UniformTypeIdentifiers
import AgyBotCore

struct ChatPaneView: View {
    @Bindable var store: AppStore
    let entity: Entity

    @Environment(\.colorScheme) private var colorScheme
    @State private var showModelPopover = false
    @State private var showFontSizePopover = false
    @State private var showSessionsPopover = false
    @State private var isDropTargeted = false
    @State private var scrollTracker = ScrollPositionTracker()

    private var hasActiveRun: Bool { store.runningThreadIds.contains(entity.id) }
    private var hasPendingPermission: Bool { !store.pendingPermissions(for: entity.id).isEmpty }

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                chatHeader
                Divider().overlay(AgyTheme.hairline(colorScheme))
                if store.showLegacyPluginNotice, let legacyVer = store.detectedLegacyPluginVersion {
                    legacyPluginNoticeBanner(version: legacyVer)
                    Divider().overlay(AgyTheme.hairline(colorScheme))
                }
                messageStream
                ActiveRunFooterView(store: store, entity: entity)
                ComposerView(store: store, entity: entity)
            }
            .background(AgyTheme.canvasBackground(colorScheme))

            if isDropTargeted {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .strokeBorder(AgyTheme.accent(colorScheme), style: StrokeStyle(lineWidth: 2, dash: [8, 6]))
                    .background(AgyTheme.accent(colorScheme).opacity(0.08).clipShape(RoundedRectangle(cornerRadius: 14)))
                    .overlay {
                        VStack(spacing: 8) {
                            Image(systemName: "arrow.down.doc.fill")
                                .font(.system(size: 32))
                                .foregroundStyle(AgyTheme.accent(colorScheme))
                            Text(store.t(.dropFilesHint))
                                .font(.system(size: 14, weight: .semibold))
                        }
                    }
                    .padding(16)
                    .allowsHitTesting(false)
            }
        }
        .onDrop(of: [.fileURL, .image], isTargeted: $isDropTargeted) { providers in
            handleDrop(providers: providers)
        }
    }

    // MARK: - Header + Quick Model Switcher

    private var chatHeader: some View {
        HStack(spacing: 10) {
            EntityAvatarView(
                entity: entity,
                allEntities: store.entities,
                client: store.currentAPIClient(),
                size: 34,
                liveRingMode: hasPendingPermission ? .permission : (hasActiveRun ? .running : .none)
            )

            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 7) {
                    Text(entity.name)
                        .font(.system(size: 14, weight: .semibold))
                        .lineLimit(1)
                    if !entity.role.isEmpty {
                        Text(entity.role)
                            .font(.system(size: 10.5, weight: .medium))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1.5)
                            .background(Capsule().fill(Color.primary.opacity(0.06)))
                            .lineLimit(1)
                    }
                }

                if entity.kind != .group {
                    Button {
                        showModelPopover.toggle()
                        Task { await store.refreshLocalModels() }
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: entity.engine == .local ? "cpu" : "cloud")
                                .font(.system(size: 10))
                            Text(modelPillLabel)
                                .font(.system(size: 11, weight: .medium))
                            Image(systemName: "chevron.down")
                                .font(.system(size: 8.5, weight: .bold))
                        }
                        .foregroundStyle(AgyTheme.accent(colorScheme))
                    }
                    .buttonStyle(.plain)
                    .popover(isPresented: $showModelPopover, arrowEdge: .bottom) {
                        quickModelSwitcherPopover
                    }
                } else {
                    Text(entity.subtitle)
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                }
            }

            Spacer()

            HStack(spacing: 4) {
                topEngineOriginBadge
                    .padding(.trailing, 4)

                if entity.kind != .group {
                    Button {
                        showSessionsPopover.toggle()
                        if showSessionsPopover {
                            Task { await store.loadSessions(for: entity.id) }
                        }
                    } label: {
                        Image(systemName: "clock.arrow.circlepath")
                            .font(.system(size: 13.5, weight: .medium))
                            .foregroundStyle(showSessionsPopover ? AgyTheme.accent(colorScheme) : .secondary)
                            .frame(width: 28, height: 28)
                            .background(
                                RoundedRectangle(cornerRadius: 7, style: .continuous)
                                    .fill(showSessionsPopover ? AgyTheme.accent(colorScheme).opacity(0.14) : Color.clear)
                            )
                    }
                    .buttonStyle(.plain)
                    .help(store.t(.sessionsHistory))
                    .popover(isPresented: $showSessionsPopover, arrowEdge: .bottom) {
                        sessionHistoryPopover
                    }

                    Button {
                        Task { await store.startNewSession(for: entity.id) }
                    } label: {
                        Image(systemName: "plus.bubble")
                            .font(.system(size: 13.5, weight: .medium))
                            .foregroundStyle(.secondary)
                            .frame(width: 28, height: 28)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .help("\(store.t(.newSessionAction)) (/new)")
                }

                Button {
                    showFontSizePopover.toggle()
                } label: {
                    Text("Aa")
                        .font(.system(size: 12.5, weight: .semibold, design: .rounded))
                        .foregroundStyle(
                            (showFontSizePopover || store.fontSize != .standard)
                                ? AgyTheme.accent(colorScheme)
                                : .secondary
                        )
                        .frame(width: 28, height: 28)
                        .background(
                            RoundedRectangle(cornerRadius: 7, style: .continuous)
                                .fill(showFontSizePopover ? AgyTheme.accent(colorScheme).opacity(0.14) : Color.clear)
                        )
                }
                .buttonStyle(.plain)
                .help(store.t(.fontSizeTooltip))
                .popover(isPresented: $showFontSizePopover, arrowEdge: .bottom) {
                    fontSizePopover
                }

                Button {
                    store.appearance = (colorScheme == .dark) ? .light : .dark
                } label: {
                    Image(systemName: colorScheme == .dark ? "sun.max" : "moon")
                        .font(.system(size: 13.5, weight: .medium))
                        .foregroundStyle(.secondary)
                        .frame(width: 28, height: 28)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help(store.t(.toggleThemeTooltip))

                Button {
                    store.showInspector.toggle()
                } label: {
                    Image(systemName: "sidebar.right")
                        .font(.system(size: 14))
                        .foregroundStyle(store.showInspector ? AgyTheme.accent(colorScheme) : .secondary)
                        .frame(width: 28, height: 28)
                        .background(
                            RoundedRectangle(cornerRadius: 7, style: .continuous)
                                .fill(store.showInspector ? AgyTheme.accent(colorScheme).opacity(0.14) : Color.clear)
                        )
                }
                .buttonStyle(.plain)
                .help(store.t(.inspector))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .background(AgyTheme.canvasBackground(colorScheme))
    }

    private var modelPillLabel: String {
        if entity.engine == .local {
            return entity.model.isEmpty ? "Local LLM" : entity.model
        }
        return AcpModelCatalog.displayLabel(for: entity.model)
    }

    @ViewBuilder
    private var topEngineOriginBadge: some View {
        let portSuffix = store.activePort.map { ":\($0)" } ?? ""
        switch store.sidecarOrigin {
        case .managedBuiltIn:
            HStack(spacing: 5) {
                Image(systemName: "cpu")
                    .font(.system(size: 10.5, weight: .semibold))
                Text("\(store.t(.engineBadgeBuiltIn)) \(portSuffix)")
                    .font(.system(size: 11, weight: .semibold, design: .rounded))
                    .lineLimit(1)
            }
            .foregroundStyle(AgyTheme.accent(colorScheme))
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(
                Capsule().fill(AgyTheme.accent(colorScheme).opacity(colorScheme == .dark ? 0.18 : 0.11))
            )
            .overlay(
                Capsule().strokeBorder(AgyTheme.accent(colorScheme).opacity(0.32), lineWidth: 0.7)
            )
        case .externalPlugin:
            HStack(spacing: 5) {
                Image(systemName: "puzzlepiece.extension.fill")
                    .font(.system(size: 10.5, weight: .semibold))
                Text("\(store.t(.engineBadgePlugin)) \(portSuffix)")
                    .font(.system(size: 11, weight: .semibold, design: .rounded))
                    .lineLimit(1)
            }
            .foregroundStyle(Color.green)
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(
                Capsule().fill(Color.green.opacity(colorScheme == .dark ? 0.18 : 0.11))
            )
            .overlay(
                Capsule().strokeBorder(Color.green.opacity(0.34), lineWidth: 0.7)
            )
        case .remote:
            HStack(spacing: 5) {
                Image(systemName: "network")
                    .font(.system(size: 10.5, weight: .semibold))
                Text(store.t(.engineBadgeRemote))
                    .font(.system(size: 11, weight: .semibold, design: .rounded))
                    .lineLimit(1)
            }
            .foregroundStyle(Color.purple)
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(
                Capsule().fill(Color.purple.opacity(colorScheme == .dark ? 0.18 : 0.11))
            )
            .overlay(
                Capsule().strokeBorder(Color.purple.opacity(0.34), lineWidth: 0.7)
            )
        case .unknown:
            EmptyView()
        }
    }

    private func legacyPluginNoticeBanner(version: String) -> some View {
        let portText = store.activePort.map(String.init) ?? "8792"
        return HStack(spacing: 8) {
            Image(systemName: "arrow.up.circle.fill")
                .font(.system(size: 12))
                .foregroundStyle(.orange)
            Text(store.t(.legacyPluginBanner, vars: ["ver": version, "port": portText]))
                .font(.system(size: 11.5))
                .foregroundStyle(.secondary)
                .lineLimit(2)
            Spacer(minLength: 6)
            Button(store.t(.recheckPluginBtn)) {
                Task { await store.resolveLocalEngineAndConnect() }
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            Button {
                store.showLegacyPluginNotice = false
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .frame(width: 20, height: 20)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 7)
        .background(Color.orange.opacity(colorScheme == .dark ? 0.12 : 0.08))
    }

    private var sessionHistoryPopover: some View {
        let sessions = store.sessionsByBot[entity.id] ?? []
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(store.t(.sessionsHistory))
                    .font(.system(size: 12.5, weight: .semibold))
                Spacer()
                Button {
                    showSessionsPopover = false
                    Task { await store.startNewSession(for: entity.id) }
                } label: {
                    Label(store.t(.newSessionAction), systemImage: "plus")
                        .font(.system(size: 11.5, weight: .semibold))
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }

            Divider()

            if store.isLoadingSessions && sessions.isEmpty {
                HStack {
                    Spacer()
                    ProgressView().controlSize(.small)
                    Spacer()
                }
                .padding(.vertical, 24)
            } else if sessions.isEmpty {
                Text(store.t(.noArchivedSessions))
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .padding(.vertical, 16)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(sessions) { sess in
                            HStack(spacing: 8) {
                                Button {
                                    showSessionsPopover = false
                                    if !sess.isActive {
                                        Task { await store.activateSession(sess, for: entity.id) }
                                    }
                                } label: {
                                    VStack(alignment: .leading, spacing: 3) {
                                        HStack(spacing: 6) {
                                            Text(sess.title.isEmpty ? store.t(.untitledSession) : sess.title)
                                                .font(.system(size: 12.5, weight: sess.isActive ? .semibold : .regular))
                                                .foregroundStyle(.primary)
                                                .lineLimit(1)
                                            if sess.isActive {
                                                Text(store.t(.activeSessionBadge))
                                                    .font(.system(size: 9.5, weight: .semibold))
                                                    .foregroundStyle(.white)
                                                    .padding(.horizontal, 5)
                                                    .padding(.vertical, 1)
                                                    .background(Capsule().fill(AgyTheme.accent(colorScheme)))
                                            }
                                        }
                                        HStack(spacing: 6) {
                                            Text("\(sess.messageCount) msgs")
                                                .font(.system(size: 10.5, design: .monospaced))
                                                .foregroundStyle(.secondary)
                                            if sess.contextUsed > 0 {
                                                Text("· \(ContextUsageInfo.formatTokens(sess.contextUsed))")
                                                    .font(.system(size: 10.5, design: .monospaced))
                                                    .foregroundStyle(.secondary)
                                            }
                                            if !sess.updatedAt.isEmpty {
                                                Text("· \(String(sess.updatedAt.prefix(10)))")
                                                    .font(.system(size: 10.5, design: .monospaced))
                                                    .foregroundStyle(.tertiary)
                                            }
                                        }
                                    }
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)

                                if !sess.isActive {
                                    Button {
                                        Task { await store.deleteSession(sess, for: entity.id) }
                                    } label: {
                                        Image(systemName: "trash")
                                            .font(.system(size: 11))
                                            .foregroundStyle(.secondary)
                                            .frame(width: 22, height: 22)
                                    }
                                    .buttonStyle(.plain)
                                    .help(store.t(.delete))
                                }
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 6)
                            .background(
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .fill(sess.isActive ? AgyTheme.accent(colorScheme).opacity(0.11) : Color.clear)
                            )
                        }
                    }
                }
                .frame(maxHeight: 300)
            }
        }
        .padding(12)
        .frame(width: 310)
    }

    private var fontSizePopover: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(store.t(.fontSizeLabel))
                    .font(.system(size: 12, weight: .semibold))
                Spacer()
                Text("\(String(format: "%.1f", store.fontSize.bodySize)) pt")
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundStyle(.secondary)
            }

            HStack(spacing: 4) {
                ForEach(FontSizeLevel.allCases, id: \.self) { level in
                    let isSelected = store.fontSize == level
                    Button {
                        store.fontSize = level
                    } label: {
                        Text(fontSizeLabel(for: level))
                            .font(.system(size: 11.5, weight: isSelected ? .semibold : .regular))
                            .foregroundStyle(isSelected ? .white : .primary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 5)
                            .background(
                                RoundedRectangle(cornerRadius: 7, style: .continuous)
                                    .fill(isSelected ? AgyTheme.accent(colorScheme) : Color.primary.opacity(0.06))
                            )
                    }
                    .buttonStyle(.plain)
                }
            }

            HStack(spacing: 6) {
                Button {
                    store.decreaseFontSize()
                } label: {
                    Image(systemName: "minus")
                        .font(.system(size: 11, weight: .semibold))
                        .frame(width: 26, height: 22)
                        .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.06)))
                }
                .buttonStyle(.plain)
                .disabled(store.fontSize == .compact)

                Button {
                    store.resetFontSize()
                } label: {
                    Text("⌘0")
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 8)
                        .frame(height: 22)
                        .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.06)))
                }
                .buttonStyle(.plain)

                Button {
                    store.increaseFontSize()
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 11, weight: .semibold))
                        .frame(width: 26, height: 22)
                        .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.06)))
                }
                .buttonStyle(.plain)
                .disabled(store.fontSize == .large)

                Spacer()
                Text("⌘- / ⌘+")
                    .font(.system(size: 10.5, design: .monospaced))
                    .foregroundStyle(.tertiary)
            }
        }
        .padding(12)
        .frame(width: 248)
    }

    private func fontSizeLabel(for level: FontSizeLevel) -> String {
        switch level {
        case .compact: return store.t(.fontSizeCompact)
        case .standard: return store.t(.fontSizeStandard)
        case .comfortable: return store.t(.fontSizeComfortable)
        case .large: return store.t(.fontSizeLarge)
        }
    }

    private var quickModelSwitcherPopover: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text(store.t(.acpCloudModels))
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 8)

                ForEach(AcpModelCatalog.groups) { group in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(group.label)
                            .font(.system(size: 10.5, weight: .medium))
                            .foregroundStyle(.tertiary)
                            .padding(.horizontal, 8)
                            .padding(.top, 2)
                        ForEach(group.options) { opt in
                            let selected = entity.engine == .acp && entity.model == opt.value
                            Button {
                                showModelPopover = false
                                Task { await store.switchModel(for: entity.id, engine: .acp, model: opt.value) }
                            } label: {
                                HStack {
                                    Text(opt.label)
                                        .font(.system(size: 12.5))
                                    Spacer()
                                    if selected {
                                        Image(systemName: "checkmark")
                                            .font(.system(size: 11, weight: .semibold))
                                            .foregroundStyle(AgyTheme.accent(colorScheme))
                                    }
                                }
                                .padding(.horizontal, 8)
                                .padding(.vertical, 5)
                                .background(
                                    RoundedRectangle(cornerRadius: 6)
                                        .fill(selected ? AgyTheme.accent(colorScheme).opacity(0.12) : Color.clear)
                                )
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                if entity.kind != .chief {
                    Divider()
                    Text(store.t(.localOpenAIModels))
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 8)

                    if store.localModels.isEmpty {
                        Text(store.t(.noLocalModels))
                            .font(.system(size: 11.5))
                            .foregroundStyle(.tertiary)
                            .padding(.horizontal, 8)
                    } else {
                        ForEach(store.localModels) { lm in
                            let selected = entity.engine == .local && entity.model == lm.id
                            Button {
                                showModelPopover = false
                                Task { await store.switchModel(for: entity.id, engine: .local, model: lm.id) }
                            } label: {
                                HStack {
                                    Text(lm.displayName)
                                        .font(.system(size: 12.5))
                                        .lineLimit(1)
                                    Spacer()
                                    if selected {
                                        Image(systemName: "checkmark")
                                            .font(.system(size: 11, weight: .semibold))
                                            .foregroundStyle(AgyTheme.accent(colorScheme))
                                    }
                                }
                                .padding(.horizontal, 8)
                                .padding(.vertical, 5)
                                .background(
                                    RoundedRectangle(cornerRadius: 6)
                                        .fill(selected ? AgyTheme.accent(colorScheme).opacity(0.12) : Color.clear)
                                )
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .padding(10)
        }
        .frame(width: 270, height: 360)
    }

    // MARK: - Message Stream (Isolated history vs live run to prevent 16Hz re-layout jitter)

    private var messageStream: some View {
        let messages = store.messages(for: entity.id)
        let pagination = store.paginationByThread[entity.id] ?? ThreadPaginationState()
        let activeRunId = store.activeRunIdByThread[entity.id]

        return ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if pagination.hasMoreBefore {
                        HStack {
                            Spacer()
                            Button {
                                let anchorId = messages.first?.id
                                Task {
                                    await store.loadOlderMessages(for: entity.id)
                                    if let anchorId {
                                        proxy.scrollTo(anchorId, anchor: .top)
                                    }
                                }
                            } label: {
                                HStack(spacing: 6) {
                                    if pagination.isLoadingOlder {
                                        ProgressView().controlSize(.mini)
                                    }
                                    Text(pagination.isLoadingOlder ? store.t(.loadingOlder) : store.t(.loadOlderMessages))
                                        .font(.system(size: 12, weight: .medium))
                                }
                                .padding(.horizontal, 14)
                                .padding(.vertical, 6)
                                .background(Capsule().fill(AgyTheme.accent(colorScheme).opacity(0.14)))
                                .foregroundStyle(AgyTheme.accent(colorScheme))
                            }
                            .buttonStyle(.plain)
                            .disabled(pagination.isLoadingOlder)
                            Spacer()
                        }
                        .padding(.top, 4)
                    }

                    if messages.isEmpty && !hasActiveRun {
                        VStack(spacing: 10) {
                            EntityAvatarView(
                                entity: entity,
                                allEntities: store.entities,
                                client: store.currentAPIClient(),
                                size: 52
                            )
                            Text(store.t(.noMessagesYet, vars: ["name": entity.name]))
                                .font(.system(size: 13.5))
                                .foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.top, 90)
                    } else {
                        ForEach(messages) { msg in
                            MessageBubbleView(message: msg, threadEntity: entity, store: store)
                                .id(msg.id)
                        }
                    }

                    // Isolated live run observer — only this section updates during active streaming runs
                    LiveRunStreamSection(
                        store: store,
                        entity: entity,
                        onStreamingGrew: {
                            if scrollTracker.isNearBottom(threshold: 120) {
                                proxy.scrollTo("bottom_anchor", anchor: .bottom)
                            }
                        }
                    )

                    Color.clear
                        .frame(height: 1)
                        .background(ScrollBottomTrackerView(tracker: scrollTracker))
                        .id("bottom_anchor")
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 14)
            }
            .onChange(of: entity.id) { _, _ in
                proxy.scrollTo("bottom_anchor", anchor: .bottom)
            }
            .onChange(of: messages.last?.id) { _, _ in
                let isUserSent = messages.last?.isUser == true
                if isUserSent || scrollTracker.isNearBottom(threshold: 160) {
                    withAnimation(.easeOut(duration: 0.14)) {
                        proxy.scrollTo("bottom_anchor", anchor: .bottom)
                    }
                }
            }
            .onChange(of: activeRunId) { oldId, newId in
                if oldId == nil, newId != nil, scrollTracker.isNearBottom(threshold: 160) {
                    proxy.scrollTo("bottom_anchor", anchor: .bottom)
                }
            }
        }
    }

    private func handleDrop(providers: [NSItemProvider]) -> Bool {
        var handled = false
        for provider in providers.prefix(5) {
            if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
                handled = true
                provider.loadItem(forTypeIdentifier: UTType.fileURL.identifier, options: nil) { item, _ in
                    let url: URL?
                    if let u = item as? URL {
                        url = u
                    } else if let data = item as? Data {
                        url = URL(dataRepresentation: data, relativeTo: nil)
                    } else {
                        url = nil
                    }
                    guard let fileURL = url, let data = try? Data(contentsOf: fileURL), !data.isEmpty else { return }
                    let mime = UTType(filenameExtension: fileURL.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
                    let name = fileURL.lastPathComponent
                    Task { @MainActor in
                        await store.uploadAttachment(data: data, filename: name, mimeType: mime)
                    }
                }
            }
        }
        return handled
    }
}

// MARK: - Zero-Overhead Scroll Position Tracker (Respects User Scroll-Up)

@MainActor
private final class ScrollPositionTracker {
    weak var scrollView: NSScrollView?

    func isNearBottom(threshold: CGFloat = 120) -> Bool {
        guard let scrollView, let docView = scrollView.documentView else { return true }
        let visible = scrollView.documentVisibleRect
        let bounds = docView.bounds
        if bounds.height <= visible.height + 12 {
            return true
        }
        if docView.isFlipped {
            return (bounds.maxY - visible.maxY) <= threshold
        } else {
            return (visible.minY - bounds.minY) <= threshold
        }
    }
}

private struct ScrollBottomTrackerView: NSViewRepresentable {
    let tracker: ScrollPositionTracker

    func makeNSView(context: Context) -> AnchorNSView {
        let view = AnchorNSView()
        view.tracker = tracker
        return view
    }

    func updateNSView(_ nsView: AnchorNSView, context: Context) {
        nsView.tracker = tracker
        if let sv = nsView.enclosingScrollView {
            tracker.scrollView = sv
        }
    }

    final class AnchorNSView: NSView {
        weak var tracker: ScrollPositionTracker?

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if let sv = enclosingScrollView {
                tracker?.scrollView = sv
            }
        }
    }
}

// MARK: - Isolated Live Run Section & Footer (Decoupled from Static History)

private struct LiveRunStreamSection: View {
    @Bindable var store: AppStore
    let entity: Entity
    let onStreamingGrew: () -> Void

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let runs = store.executingRuns(for: entity.id)
        if !runs.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(runs) { run in
                    liveRunBubble(run)
                        .id("live_\(run.runId)")
                }
            }
            .onChange(of: runs.first?.partialText.count ?? 0) { _, newCount in
                if newCount > 0 {
                    onStreamingGrew()
                }
            }
        }
    }

    private func liveRunBubble(_ run: ActiveRun) -> some View {
        let bot = store.entity(for: run.botId) ?? entity
        let recentTools = Array(run.toolCalls.suffix(6))
        let thinkingPreview = stableTailParagraph(from: run.thinking)

        return HStack(alignment: .top, spacing: 10) {
            EntityAvatarView(
                entity: bot,
                allEntities: store.entities,
                client: store.currentAPIClient(),
                size: 28,
                liveRingMode: .running
            )

            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    ProgressView().controlSize(.mini)
                    Text(run.label ?? (run.status == "tool_calling" ? store.t(.toolRunning) : store.t(.thinkingLive)))
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(AgyTheme.accent(colorScheme))
                        .lineLimit(1)
                    if !run.toolCalls.isEmpty {
                        Text(store.t(.stepsCount, vars: ["n": "\(run.toolCalls.count)"]))
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundStyle(.secondary)
                    }
                }

                if !recentTools.isEmpty {
                    FlowLayout(spacing: 5) {
                        ForEach(Array(recentTools.enumerated()), id: \.offset) { _, tc in
                            Text(tc.displayLabel)
                                .font(.system(size: 10.5, design: .monospaced))
                                .padding(.horizontal, 7)
                                .padding(.vertical, 3)
                                .background(RoundedRectangle(cornerRadius: 5).fill(AgyTheme.codeBackground(colorScheme)))
                                .foregroundStyle(tc.isRunning ? AgyTheme.accent(colorScheme) : .secondary)
                                .lineLimit(1)
                                .truncationMode(.tail)
                        }
                    }
                }

                if !thinkingPreview.isEmpty {
                    Text(thinkingPreview)
                        .font(.system(size: max(11.5, CGFloat(store.fontSize.bodySize) - 1.5)))
                        .foregroundStyle(.secondary)
                        .lineLimit(4)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if !run.partialText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    Divider().overlay(AgyTheme.hairline(colorScheme))
                    MarkdownContentView(text: run.partialText, fontSize: store.fontSize, isUserBubble: false)
                }
            }
            .padding(.horizontal, 13)
            .padding(.vertical, 10)
            .background(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(AgyTheme.elevatedSurface(colorScheme))
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .strokeBorder(AgyTheme.accent(colorScheme).opacity(0.35), lineWidth: 0.9)
            )
            .frame(maxWidth: 740, alignment: .leading)

            Spacer(minLength: 48)
        }
    }

    /// Shows the latest clean paragraph (or bounded tail on newline/word boundaries) without shifting
    /// characters off the front on every token.
    private func stableTailParagraph(from raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "" }
        let paragraphs = trimmed
            .components(separatedBy: "\n\n")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        let latest = paragraphs.last ?? trimmed
        if latest.count <= 320 { return latest }
        let startIdx = latest.index(latest.endIndex, offsetBy: -320)
        if let spaceIdx = latest[startIdx...].firstIndex(where: { $0 == " " || $0 == "\n" }) {
            return "…" + String(latest[latest.index(after: spaceIdx)...])
        }
        return "…" + String(latest[startIdx...])
    }
}

private struct ActiveRunFooterView: View {
    @Bindable var store: AppStore
    let entity: Entity

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let permissions = store.pendingPermissions(for: entity.id)
        let executingRuns = store.executingRuns(for: entity.id)
        let queuedRuns = store.queuedRuns(for: entity.id)
        let primaryRun = executingRuns.first

        VStack(spacing: 0) {
            if !permissions.isEmpty {
                Divider().overlay(AgyTheme.hairline(colorScheme))
                VStack(spacing: 8) {
                    ForEach(permissions) { perm in
                        PermissionCardView(perm: perm, store: store)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
            }

            if !queuedRuns.isEmpty {
                Divider().overlay(AgyTheme.hairline(colorScheme))
                queuedMessagesTray(queuedRuns)
            }

            if let primaryRun {
                Divider().overlay(AgyTheme.hairline(colorScheme))
                TimelineView(.periodic(from: .now, by: 1.0)) { context in
                    let elapsed: Int = {
                        guard let started = primaryRun.startedAt else { return 0 }
                        return max(0, Int(context.date.timeIntervalSince1970 - started / 1000.0))
                    }()
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.mini)
                        Text("\(primaryRun.botName ?? entity.name): \(primaryRun.label ?? store.t(.thinkingLive))")
                            .font(.system(size: 12, weight: .medium))
                            .lineLimit(1)
                        if elapsed > 0 {
                            Text("\(elapsed)s")
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(AgyTheme.accent(colorScheme))
                        }
                        Spacer()
                        Button(store.t(.stop)) {
                            Task { await store.cancelRun(primaryRun.runId) }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .tint(.red)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 7)
                    .background(AgyTheme.elevatedSurface(colorScheme))
                }
            }
        }
    }

    private func queuedMessagesTray(_ queuedRuns: [ActiveRun]) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Image(systemName: "clock.arrow.circlepath")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(AgyTheme.accent(colorScheme))
                Text(store.t(.queuedMessagesHeader, vars: ["n": "\(queuedRuns.count)"]))
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundStyle(.secondary)
                Spacer()
            }

            ForEach(Array(queuedRuns.enumerated()), id: \.element.id) { idx, qRun in
                HStack(spacing: 8) {
                    Text("\(idx + 1)")
                        .font(.system(size: 10, weight: .semibold, design: .monospaced))
                        .foregroundStyle(.secondary)
                        .frame(width: 18, height: 18)
                        .background(Circle().fill(Color.primary.opacity(0.07)))

                    Text(store.previewText(for: qRun))
                        .font(.system(size: 12))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                        .truncationMode(.tail)

                    Spacer(minLength: 8)

                    Button {
                        Task { await store.sendQueuedRunImmediately(runId: qRun.runId, threadId: entity.id) }
                    } label: {
                        HStack(spacing: 3) {
                            Image(systemName: "bolt.fill")
                                .font(.system(size: 9.5, weight: .semibold))
                            Text(store.t(.sendImmediately))
                                .font(.system(size: 11, weight: .semibold))
                        }
                        .foregroundStyle(AgyTheme.accent(colorScheme))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3.5)
                        .background(
                            Capsule().fill(AgyTheme.accent(colorScheme).opacity(0.14))
                        )
                    }
                    .buttonStyle(.plain)
                    .help(store.t(.sendImmediatelyTooltip))

                    Button {
                        Task { await store.cancelRun(qRun.runId) }
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(.secondary)
                            .frame(width: 20, height: 20)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .help(store.t(.removeQueuedTooltip))
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(
                    RoundedRectangle(cornerRadius: 9, style: .continuous)
                        .fill(AgyTheme.canvasBackground(colorScheme))
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 9, style: .continuous)
                        .strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.7)
                )
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(AgyTheme.elevatedSurface(colorScheme).opacity(0.7))
    }
}

private struct PermissionCardView: View {
    let perm: PendingPermission
    @Bindable var store: AppStore

    @Environment(\.colorScheme) private var colorScheme
    @State private var showRawInput = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Image(systemName: "exclamationmark.shield.fill")
                    .foregroundStyle(.orange)
                Text("\(perm.botName ?? "Agent") · \(store.t(.permissionTitle))")
                    .font(.system(size: 12.5, weight: .semibold))
                Spacer()
                Text(perm.displayKind)
                    .font(.system(size: 10.5, design: .monospaced))
                    .foregroundStyle(.secondary)
            }

            Text(perm.displayTitle)
                .font(.system(size: 12.5, design: .monospaced))
                .foregroundStyle(.primary)

            if let rawInput = perm.toolCall?.rawInputText, !rawInput.isEmpty {
                DisclosureGroup(store.t(.permissionDetails), isExpanded: $showRawInput) {
                    ScrollView {
                        Text(rawInput)
                            .font(.system(size: 11, design: .monospaced))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .textSelection(.enabled)
                    }
                    .frame(maxHeight: 120)
                    .padding(6)
                    .background(RoundedRectangle(cornerRadius: 6).fill(AgyTheme.codeBackground(colorScheme)))
                }
                .font(.system(size: 11.5))
            }

            HStack(spacing: 8) {
                if perm.options.isEmpty {
                    Button(store.t(.permissionApprove)) {
                        Task { await store.resolvePermission(id: perm.id, optionId: "allow_once", cancelled: false) }
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)

                    Button(store.t(.permissionReject)) {
                        Task { await store.resolvePermission(id: perm.id, optionId: nil, cancelled: true) }
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .tint(.red)
                } else {
                    ForEach(perm.options) { opt in
                        if opt.isDestructiveOrReject {
                            Button(opt.name) {
                                Task { await store.resolvePermission(id: perm.id, optionId: opt.optionId, cancelled: false) }
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                            .tint(.red)
                        } else {
                            Button(opt.name) {
                                Task { await store.resolvePermission(id: perm.id, optionId: opt.optionId, cancelled: false) }
                            }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                        }
                    }
                }
                Spacer()
            }
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(AgyTheme.elevatedSurface(colorScheme))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(Color.orange.opacity(0.5), lineWidth: 1)
        )
    }
}
