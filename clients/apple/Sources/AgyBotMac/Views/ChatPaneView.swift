import SwiftUI
import AppKit
import UniformTypeIdentifiers
import AgyBotCore

struct ChatPaneView: View {
    @Bindable var store: AppStore
    let entity: Entity
    var isSidebarCollapsed: Bool = false
    var toggleSidebar: (() -> Void)? = nil

    @Environment(\.colorScheme) private var colorScheme
    @State private var showModelPopover = false
    @State private var showSessionsPopover = false
    @State private var isDropTargeted = false
    @State private var isSidebarToggleHovered = false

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
                ThreadMessageStreamView(store: store, entity: entity)
                    .id("\(entity.id)::\(entity.agyConversationId ?? "")")
                ActiveRunFooterView(store: store, entity: entity)
                ComposerView(store: store, entity: entity)
                    .zIndex(10)
            }
            .ignoresSafeArea(.container, edges: .top)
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
            if isSidebarCollapsed {
                Color.clear
                    .frame(width: 66, height: 1)

                Button {
                    toggleSidebar?()
                } label: {
                    Image(systemName: "sidebar.left")
                        .font(.system(size: 13.5, weight: .medium))
                        .foregroundStyle(isSidebarToggleHovered ? Color.primary : Color.secondary)
                        .frame(width: 28, height: 28)
                        .background(
                            RoundedRectangle(cornerRadius: 7, style: .continuous)
                                .fill(isSidebarToggleHovered ? Color.primary.opacity(0.08) : Color.clear)
                        )
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .onHover { isSidebarToggleHovered = $0 }
                .help("Toggle Sidebar")
            }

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
                    if !entity.role.isEmpty && !(entity.kind == .group && entity.role == entity.subtitle) {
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

            WindowDragArea()
                .frame(maxWidth: .infinity, minHeight: 34, maxHeight: 34)

            HStack(spacing: 4) {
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
            return store.displayLabelForLocalModel(entity.model)
        }
        return AcpModelCatalog.displayLabel(for: entity.model, discovered: store.acpModels)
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

                let extraAcpModels = store.acpModels.filter { !AcpModelCatalog.knownModelIds.contains($0.modelId) }
                if !extraAcpModels.isEmpty {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(store.t(.acpDiscoveredModels))
                            .font(.system(size: 10.5, weight: .medium))
                            .foregroundStyle(.tertiary)
                            .padding(.horizontal, 8)
                            .padding(.top, 2)
                        ForEach(extraAcpModels) { modelInfo in
                            let selected = entity.engine == .acp && entity.model == modelInfo.modelId
                            Button {
                                showModelPopover = false
                                Task { await store.switchModel(for: entity.id, engine: .acp, model: modelInfo.modelId) }
                            } label: {
                                HStack {
                                    Text(modelInfo.name)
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
                    let groups = store.groupedLocalModels()
                    if groups.isEmpty {
                        Text(store.t(.localOpenAIModels))
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 8)
                        Text(store.t(.noLocalModels))
                            .font(.system(size: 11.5))
                            .foregroundStyle(.tertiary)
                            .padding(.horizontal, 8)
                    } else {
                        HStack(spacing: 5) {
                            Text(store.t(.localOpenAIModels))
                                .font(.system(size: 10.5, weight: .semibold))
                                .foregroundStyle(.secondary)
                            LocalModelWarningBadge(text: store.t(.localModelLimitShort))
                            Spacer()
                        }
                        .padding(.horizontal, 8)
                        .padding(.bottom, 2)

                        ForEach(groups, id: \.providerId) { group in
                            VStack(alignment: .leading, spacing: 3) {
                                Text(group.providerName)
                                    .font(.system(size: 10.5, weight: .semibold))
                                    .foregroundStyle(.secondary)
                                    .padding(.horizontal, 8)
                                    .padding(.top, 2)

                                ForEach(group.models) { lm in
                                    let selected = entity.engine == .local && entity.model == lm.id
                                    Button {
                                        showModelPopover = false
                                        Task { await store.switchModel(for: entity.id, engine: .local, model: lm.id) }
                                    } label: {
                                        HStack(spacing: 6) {
                                            Text(lm.displayName)
                                                .font(.system(size: 12.5))
                                                .lineLimit(1)
                                            if let ctx = lm.maxModelLen, ctx >= 2048 {
                                                Text(ContextUsageInfo.formatTokens(ctx))
                                                    .font(.system(size: 9.5, design: .monospaced))
                                                    .foregroundStyle(.tertiary)
                                            }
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
                }
            }
            .padding(10)
        }
        .frame(width: 270, height: 360)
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

// MARK: - Isolated Thread Message Stream & Convergence Scroll Tracker

private struct ThreadMessageStreamView: View {
    @Bindable var store: AppStore
    let entity: Entity

    @Environment(\.colorScheme) private var colorScheme
    @State private var scrollTracker = ScrollPositionTracker()
    @State private var needsInitialBottomPin = true
    @State private var dayBoundaryTick = 0

    private var hasActiveRun: Bool { store.runningThreadIds.contains(entity.id) }

    var body: some View {
        let messages = store.messages(for: entity.id)
        let pagination = store.paginationByThread[entity.id] ?? ThreadPaginationState()
        let activeRunId = store.activeRunIdByThread[entity.id]

        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    ScrollViewTopIntrospectorView(tracker: scrollTracker)
                        .frame(height: 0)

                    if pagination.hasMoreBefore {
                        HStack {
                            Spacer()
                            Button {
                                needsInitialBottomPin = false
                                scrollTracker.markUserScrolledManually()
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
                        let _ = dayBoundaryTick
                        let datedMessages = ChatTimestampFormatter.annotateDayDividers(
                            messages,
                            language: store.language
                        )
                        ForEach(datedMessages) { item in
                            if let dayLabel = item.dayDividerLabel {
                                HStack {
                                    Spacer()
                                    Text(dayLabel)
                                        .font(.system(size: 11, weight: .medium))
                                        .foregroundStyle(.secondary)
                                        .padding(.horizontal, 11)
                                        .padding(.vertical, 3.5)
                                        .background(
                                            Capsule()
                                                .fill(Color.primary.opacity(colorScheme == .dark ? 0.08 : 0.055))
                                        )
                                    Spacer()
                                }
                                .padding(.vertical, 4)
                            }
                            MessageBubbleView(
                                message: item.message,
                                threadEntity: entity,
                                dayBoundaryTick: dayBoundaryTick,
                                store: store
                            )
                                .id(item.id)
                        }
                    }

                    // Isolated live run observer — only this section updates during active streaming runs
                    LiveRunStreamSection(
                        store: store,
                        entity: entity,
                        onStreamingGrew: {
                            if !scrollTracker.isInitialPinActive &&
                                !scrollTracker.userHasScrolledManually &&
                                scrollTracker.isNearBottom(threshold: 320) {
                                scrollTracker.scrollToBottom(proxy: proxy)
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
            .onAppear {
                if !messages.isEmpty || hasActiveRun {
                    triggerInitialPin(proxy: proxy)
                }
            }
            .onDisappear {
                scrollTracker.detach()
            }
            .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged)) { _ in
                dayBoundaryTick &+= 1
            }
            .onReceive(NSWorkspace.shared.notificationCenter.publisher(for: NSWorkspace.didWakeNotification)) { _ in
                dayBoundaryTick &+= 1
            }
            .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
                dayBoundaryTick &+= 1
            }
            .onChange(of: messages.isEmpty) { wasEmpty, isEmpty in
                if wasEmpty && !isEmpty {
                    needsInitialBottomPin = true
                }
            }
            .onChange(of: messages.last?.id) { _, _ in
                if needsInitialBottomPin && !messages.isEmpty {
                    triggerInitialPin(proxy: proxy)
                    return
                }
                let isUserSent = messages.last?.isUser == true
                if isUserSent {
                    scrollTracker.clearManualScrollForUserSend()
                }
                let shouldStick = isUserSent || (!scrollTracker.userHasScrolledManually && scrollTracker.isNearBottom(threshold: 320))
                if shouldStick {
                    scrollTracker.scrollToBottom(proxy: proxy)
                } else if !scrollTracker.userHasScrolledManually {
                    scrollTracker.scheduleClampToAnchorIfOvershot(proxy: proxy)
                }
            }
            .onChange(of: activeRunId) { oldId, newId in
                if needsInitialBottomPin && newId != nil {
                    triggerInitialPin(proxy: proxy)
                    return
                }
                if oldId == nil, newId != nil,
                   !scrollTracker.userHasScrolledManually,
                   scrollTracker.isNearBottom(threshold: 240) {
                    scrollTracker.scrollToBottom(proxy: proxy)
                } else if oldId != nil, newId == nil, !scrollTracker.userHasScrolledManually {
                    let wasNear = scrollTracker.isNearBottom(threshold: 320)
                    scrollTracker.schedulePostRunSettle(proxy: proxy, stickToBottom: wasNear)
                }
            }
        }
    }

    private func triggerInitialPin(proxy: ScrollViewProxy) {
        guard needsInitialBottomPin, !scrollTracker.userHasScrolledManually else { return }
        needsInitialBottomPin = false
        scrollTracker.startInitialBottomPin(proxy: proxy)
    }
}

@MainActor
private final class ScrollPositionTracker {
    weak var scrollView: NSScrollView?
    weak var anchorView: NSView?
    private let bottomPadding: CGFloat = 14
    private(set) var userHasScrolledManually: Bool = false
    private(set) var isInitialPinActive: Bool = false
    private var initialPinTask: Task<Void, Never>?
    private var pendingScrollTask: Task<Void, Never>?
    nonisolated(unsafe) private var liveScrollObserver: (any NSObjectProtocol)?

    deinit {
        if let obs = liveScrollObserver {
            NotificationCenter.default.removeObserver(obs)
        }
    }

    func attachScrollView(_ sv: NSScrollView) {
        if scrollView === sv && liveScrollObserver != nil {
            return
        }
        if let obs = liveScrollObserver {
            NotificationCenter.default.removeObserver(obs)
            liveScrollObserver = nil
        }
        scrollView = sv
        liveScrollObserver = NotificationCenter.default.addObserver(
            forName: NSScrollView.willStartLiveScrollNotification,
            object: sv,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.markUserScrolledManually()
            }
        }
    }

    func markUserScrolledManually() {
        userHasScrolledManually = true
        isInitialPinActive = false
        initialPinTask?.cancel()
        initialPinTask = nil
        pendingScrollTask?.cancel()
        pendingScrollTask = nil
    }

    func clearManualScrollForUserSend() {
        userHasScrolledManually = false
    }

    func detach() {
        isInitialPinActive = false
        initialPinTask?.cancel()
        initialPinTask = nil
        pendingScrollTask?.cancel()
        pendingScrollTask = nil
        if let obs = liveScrollObserver {
            NotificationCenter.default.removeObserver(obs)
            liveScrollObserver = nil
        }
    }

    private func mountedAnchorView(in docView: NSView) -> NSView? {
        guard docView.isFlipped,
              let av = anchorView,
              av.window != nil,
              av.isDescendant(of: docView) else {
            return nil
        }
        return av
    }

    private func effectiveBottomY(in docView: NSView) -> CGFloat {
        if let av = mountedAnchorView(in: docView) {
            let rect = av.convert(av.bounds, to: docView)
            return min(docView.bounds.maxY, rect.maxY + bottomPadding)
        }
        return docView.bounds.maxY
    }

    func isNearBottom(threshold: CGFloat = 120) -> Bool {
        guard let scrollView, let docView = scrollView.documentView else { return true }
        let visible = scrollView.documentVisibleRect
        let bounds = docView.bounds
        let maxY = effectiveBottomY(in: docView)
        if (maxY - bounds.minY) <= visible.height + 12 {
            return true
        }
        if docView.isFlipped {
            return (maxY - visible.maxY) <= threshold
        } else {
            return (visible.minY - bounds.minY) <= threshold
        }
    }

    func startInitialBottomPin(proxy: ScrollViewProxy) {
        initialPinTask?.cancel()
        pendingScrollTask?.cancel()
        pendingScrollTask = nil
        isInitialPinActive = true

        initialPinTask = Task { @MainActor [weak self] in
            guard let self else { return }
            defer {
                self.isInitialPinActive = false
                self.initialPinTask = nil
            }

            let stepDelaysNs: [UInt64] = [0, 16_000_000, 40_000_000, 80_000_000, 120_000_000, 160_000_000]
            var prevRealMaxY: CGFloat?
            var settledCount = 0

            for (passIdx, delayNs) in stepDelaysNs.enumerated() {
                if delayNs > 0 {
                    try? await Task.sleep(nanoseconds: delayNs)
                }
                if Task.isCancelled || self.userHasScrolledManually {
                    return
                }

                guard let scrollView = self.scrollView,
                      scrollView.window != nil,
                      let docView = scrollView.documentView else {
                    proxy.scrollTo("bottom_anchor", anchor: .bottom)
                    continue
                }

                docView.layoutSubtreeIfNeeded()
                guard let av = self.mountedAnchorView(in: docView) else {
                    proxy.scrollTo("bottom_anchor", anchor: .bottom)
                    continue
                }

                let anchorRect = av.convert(av.bounds, to: docView)
                let realMaxY = min(docView.bounds.maxY, anchorRect.maxY + self.bottomPadding)
                let visHeight = scrollView.contentView.bounds.height
                let targetY = max(docView.bounds.minY, realMaxY - visHeight)
                let currentY = scrollView.documentVisibleRect.minY

                if abs(currentY - targetY) > 2 {
                    scrollView.contentView.scroll(to: NSPoint(x: 0, y: targetY))
                    scrollView.reflectScrolledClipView(scrollView.contentView)
                }

                let aligned = abs(scrollView.documentVisibleRect.minY - targetY) <= 2
                if passIdx >= 2, let prev = prevRealMaxY, abs(realMaxY - prev) < 1, aligned {
                    settledCount += 1
                    if settledCount >= 2 {
                        return
                    }
                } else {
                    settledCount = 0
                }
                prevRealMaxY = realMaxY
            }
        }
    }

    /// Scrolls via SwiftUI's ScrollViewProxy to `bottom_anchor` (which resolves real content
    /// coordinates inside LazyVStack) and then clamps only if `visibleRect` overshot the anchor.
    /// Never scrolls NSClipView to raw `docView.bounds.maxY`, which can include phantom LazyVStack tail space.
    func scrollToBottom(proxy: ScrollViewProxy) {
        guard !userHasScrolledManually else { return }
        pendingScrollTask?.cancel()
        proxy.scrollTo("bottom_anchor", anchor: .bottom)
        pendingScrollTask = Task { @MainActor [weak self] in
            await Task.yield()
            guard let self, !Task.isCancelled, !self.userHasScrolledManually else { return }
            proxy.scrollTo("bottom_anchor", anchor: .bottom)
            self.clampToAnchorIfOvershot(proxy: proxy)
            try? await Task.sleep(nanoseconds: 60_000_000)
            guard !Task.isCancelled, !self.userHasScrolledManually else { return }
            self.clampToAnchorIfOvershot(proxy: proxy)
        }
    }

    func scheduleClampToAnchorIfOvershot(proxy: ScrollViewProxy) {
        pendingScrollTask?.cancel()
        pendingScrollTask = Task { @MainActor [weak self] in
            await Task.yield()
            guard let self, !Task.isCancelled, !self.userHasScrolledManually else { return }
            self.clampToAnchorIfOvershot(proxy: proxy)
        }
    }

    func schedulePostRunSettle(proxy: ScrollViewProxy, stickToBottom: Bool) {
        pendingScrollTask?.cancel()
        pendingScrollTask = Task { @MainActor [weak self] in
            await Task.yield()
            guard let self, !Task.isCancelled, !self.userHasScrolledManually else { return }
            if stickToBottom {
                self.scrollToBottom(proxy: proxy)
                return
            }
            self.clampToAnchorIfOvershot(proxy: proxy)
            try? await Task.sleep(nanoseconds: 60_000_000)
            guard !Task.isCancelled, !self.userHasScrolledManually else { return }
            self.clampToAnchorIfOvershot(proxy: proxy)
        }
    }

    func clampToAnchorIfOvershot(proxy: ScrollViewProxy? = nil) {
        guard let scrollView, let docView = scrollView.documentView else { return }
        docView.layoutSubtreeIfNeeded()
        let bounds = docView.bounds
        let vis = scrollView.documentVisibleRect
        let visHeight = scrollView.contentView.bounds.height

        if let av = mountedAnchorView(in: docView) {
            let anchorRect = av.convert(av.bounds, to: docView)
            let realMaxY = min(bounds.maxY, anchorRect.maxY + bottomPadding)
            if vis.maxY > realMaxY + 4 || vis.minY < bounds.minY - 2 {
                let targetY = max(bounds.minY, realMaxY - visHeight)
                scrollView.contentView.scroll(to: NSPoint(x: 0, y: targetY))
                scrollView.reflectScrolledClipView(scrollView.contentView)
            }
            return
        }

        let overshot: Bool
        if docView.isFlipped {
            overshot = vis.maxY > bounds.maxY + 2 || vis.minY < bounds.minY - 2
        } else {
            overshot = vis.minY < bounds.minY - 2 || vis.maxY > bounds.maxY + 2
        }
        if overshot {
            proxy?.scrollTo("bottom_anchor", anchor: .bottom)
        }
    }
}

private struct ScrollViewTopIntrospectorView: NSViewRepresentable {
    let tracker: ScrollPositionTracker

    func makeNSView(context: Context) -> IntrospectorNSView {
        let view = IntrospectorNSView()
        view.tracker = tracker
        return view
    }

    func updateNSView(_ nsView: IntrospectorNSView, context: Context) {
        nsView.tracker = tracker
        if let sv = nsView.enclosingScrollView {
            tracker.attachScrollView(sv)
        }
    }

    final class IntrospectorNSView: NSView {
        weak var tracker: ScrollPositionTracker?

        override func viewDidMoveToSuperview() {
            super.viewDidMoveToSuperview()
            if let sv = enclosingScrollView {
                tracker?.attachScrollView(sv)
            }
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if let sv = enclosingScrollView {
                tracker?.attachScrollView(sv)
            }
        }
    }
}

private struct ScrollBottomTrackerView: NSViewRepresentable {
    let tracker: ScrollPositionTracker

    func makeNSView(context: Context) -> AnchorNSView {
        let view = AnchorNSView()
        view.tracker = tracker
        tracker.anchorView = view
        return view
    }

    func updateNSView(_ nsView: AnchorNSView, context: Context) {
        nsView.tracker = tracker
        tracker.anchorView = nsView
        if let sv = nsView.enclosingScrollView {
            tracker.attachScrollView(sv)
        }
    }

    final class AnchorNSView: NSView {
        weak var tracker: ScrollPositionTracker?

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            tracker?.anchorView = self
            if let sv = enclosingScrollView {
                tracker?.attachScrollView(sv)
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
            .onChange(of: runs.first?.toolCalls.count ?? 0) { _, newCount in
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

            let preview = perm.grantPreview
            let hasExplicitAlwaysOpt = perm.options.contains { $0.isAlwaysAllow }
            let bestAllowOptionId =
                perm.options.first(where: {
                    !$0.isDestructiveOrReject &&
                    !$0.isAlwaysAllow &&
                    ($0.kind ?? $0.optionId).lowercased().contains("allow_once")
                })?.optionId
                ?? perm.options.first(where: { !$0.isDestructiveOrReject && !$0.isAlwaysAllow })?.optionId
                ?? perm.options.first(where: { !$0.isDestructiveOrReject })?.optionId
                ?? "allow_once"

            HStack(spacing: 8) {
                if perm.options.isEmpty {
                    Button(store.t(.permissionApprove)) {
                        Task { await store.resolvePermission(id: perm.id, optionId: "allow_once", cancelled: false) }
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)

                    if let preview {
                        Button(store.t(.permissionAlwaysAllow, vars: ["tool": preview.displayLabel])) {
                            Task {
                                await store.resolvePermission(
                                    id: perm.id,
                                    optionId: "allow_once",
                                    cancelled: false,
                                    remember: true,
                                    scope: "global"
                                )
                            }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .tint(AgyTheme.accent(colorScheme))
                    }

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
                                Task {
                                    await store.resolvePermission(
                                        id: perm.id,
                                        optionId: opt.optionId,
                                        cancelled: false,
                                        remember: opt.isAlwaysAllow,
                                        scope: "global"
                                    )
                                }
                            }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                        }
                    }

                    if let preview, !hasExplicitAlwaysOpt {
                        Button(store.t(.permissionAlwaysAllow, vars: ["tool": preview.displayLabel])) {
                            Task {
                                await store.resolvePermission(
                                    id: perm.id,
                                    optionId: bestAllowOptionId,
                                    cancelled: false,
                                    remember: true,
                                    scope: "global"
                                )
                            }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .tint(AgyTheme.accent(colorScheme))
                    }
                }
                Spacer()
            }

            if let preview, hasExplicitAlwaysOpt {
                Text(store.t(.permissionWillRemember, vars: ["tool": preview.displayLabel]))
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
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
