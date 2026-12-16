import SwiftUI
import UIKit
import AgyBotCore

/// Grok-style full-screen chat stream with borderless assistant prose, live run stream, and sticky permission cards.
struct IOSChatView: View {
    @Bindable var store: AppStore
    let imageCache: IOSImageCache
    let onStarterPrompt: (String) -> Void
    let onOpenPairing: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    @State private var isPinnedToBottom = true
    @State private var showJumpButton = false
    @State private var dayBoundaryTick = 0

    private var threadId: String {
        store.selectedThreadId ?? store.selectedEntity?.id ?? "chief"
    }

    private var messages: [ChatMessage] {
        store.messages(for: threadId)
    }

    private var executingRuns: [ActiveRun] {
        store.executingRuns(for: threadId)
    }

    private var queuedRuns: [ActiveRun] {
        store.queuedRuns(for: threadId)
    }

    private var pagination: ThreadPaginationState {
        store.paginationByThread[threadId] ?? ThreadPaginationState()
    }

    var body: some View {
        VStack(spacing: 0) {
            connectionBanner

            if store.activeProfile == nil && store.entities.isEmpty {
                noHostEmptyView
            } else {
                ZStack(alignment: .bottomTrailing) {
                    ScrollViewReader { proxy in
                        ScrollView {
                            LazyVStack(alignment: .leading, spacing: 20) {
                                if pagination.hasMoreBefore {
                                    HStack {
                                        Spacer()
                                        Button {
                                            Task { await store.loadOlderMessages(for: threadId) }
                                        } label: {
                                            HStack(spacing: 6) {
                                                if pagination.isLoadingOlder {
                                                    ProgressView().scaleEffect(0.75)
                                                }
                                                Text(pagination.isLoadingOlder ? store.t(.loadingOlder) : store.t(.loadOlderMessages))
                                                    .font(.system(size: 12.5, weight: .medium))
                                            }
                                            .padding(.horizontal, 14)
                                            .padding(.vertical, 7)
                                            .background(Capsule().fill(IOSTheme.elevatedSurface(colorScheme)))
                                        }
                                        .buttonStyle(.plain)
                                        .disabled(pagination.isLoadingOlder)
                                        Spacer()
                                    }
                                    .padding(.top, 4)
                                }

                                if messages.isEmpty && executingRuns.isEmpty {
                                    emptyConversationView
                                } else {
                                    let _ = dayBoundaryTick
                                    ForEach(Array(messages.enumerated()), id: \.element.id) { idx, msg in
                                        let dayKey = ChatTimestampFormatter.localDayKey(iso: msg.createdAt)
                                        let prevDayKey = idx > 0 ? ChatTimestampFormatter.localDayKey(iso: messages[idx - 1].createdAt) : nil
                                        if let dayKey, dayKey != prevDayKey,
                                           let dayLabel = ChatTimestampFormatter.formatDayDivider(
                                               iso: msg.createdAt,
                                               language: store.language
                                           ) {
                                            HStack {
                                                Spacer()
                                                Text(dayLabel)
                                                    .font(.system(size: 12, weight: .medium))
                                                    .foregroundStyle(IOSTheme.subtleText(colorScheme))
                                                    .padding(.horizontal, 12)
                                                    .padding(.vertical, 4)
                                                    .background(
                                                        Capsule()
                                                            .fill(Color.primary.opacity(colorScheme == .dark ? 0.1 : 0.06))
                                                    )
                                                Spacer()
                                            }
                                            .padding(.vertical, 4)
                                        }
                                        IOSMessageRow(
                                            message: msg,
                                            dayBoundaryTick: dayBoundaryTick,
                                            store: store,
                                            imageCache: imageCache,
                                            isGroupChat: store.selectedEntity?.kind == .group
                                        )
                                        .id(msg.id)
                                    }
                                }

                                ForEach(executingRuns) { run in
                                    IOSLiveRunCard(
                                        run: run,
                                        store: store,
                                        imageCache: imageCache
                                    )
                                    .id("live_\(run.runId)")
                                }

                                if !queuedRuns.isEmpty {
                                    queuedRunsBar
                                }

                                // Explicit bottom sentinel (never use .defaultScrollAnchor(.bottom) with dynamic streaming)
                                Color.clear
                                    .frame(height: 8)
                                    .id("bottom_anchor")
                                    .onAppear {
                                        isPinnedToBottom = true
                                        showJumpButton = false
                                    }
                                    .onDisappear {
                                        if !messages.isEmpty || !executingRuns.isEmpty {
                                            isPinnedToBottom = false
                                            showJumpButton = true
                                        }
                                    }
                            }
                            .padding(.horizontal, 18)
                            .padding(.top, 16)
                            .padding(.bottom, 16)
                        }
                        .scrollDismissesKeyboard(.interactively)
                        .onChange(of: threadId) { _, _ in
                            isPinnedToBottom = true
                            showJumpButton = false
                            DispatchQueue.main.async {
                                proxy.scrollTo("bottom_anchor", anchor: .bottom)
                            }
                        }
                        .onChange(of: messages.last?.id) { _, _ in
                            if isPinnedToBottom {
                                withAnimation(.easeOut(duration: 0.2)) {
                                    proxy.scrollTo("bottom_anchor", anchor: .bottom)
                                }
                            }
                        }
                        .onChange(of: executingRuns.map(\.partialText).joined().count) { _, _ in
                            if isPinnedToBottom {
                                proxy.scrollTo("bottom_anchor", anchor: .bottom)
                            }
                        }
                        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged)) { _ in
                            dayBoundaryTick &+= 1
                        }
                        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in
                            dayBoundaryTick &+= 1
                        }

                        if showJumpButton {
                            Button {
                                IOSHaptics.impact(.light)
                                isPinnedToBottom = true
                                showJumpButton = false
                                withAnimation(.easeOut(duration: 0.22)) {
                                    proxy.scrollTo("bottom_anchor", anchor: .bottom)
                                }
                            } label: {
                                Image(systemName: "arrow.down")
                                    .font(.system(size: 13, weight: .bold))
                                    .foregroundStyle(.primary)
                                    .frame(width: 36, height: 36)
                                    .background(
                                        Circle()
                                            .fill(IOSTheme.elevatedSurface(colorScheme))
                                            .shadow(color: .black.opacity(0.22), radius: 6, y: 2)
                                    )
                                    .overlay(
                                        Circle()
                                            .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 1)
                                    )
                            }
                            .buttonStyle(.plain)
                            .padding(.trailing, 16)
                            .padding(.bottom, 12)
                            .transition(.scale.combined(with: .opacity))
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var connectionBanner: some View {
        switch store.connectionStatus {
        case .reconnecting:
            bannerPill(color: .orange, text: store.t(.statusReconnecting), actionTitle: nil, action: nil)
        case .offline(let msg):
            bannerPill(
                color: .red,
                text: "\(store.t(.statusOffline)): \(msg)",
                actionTitle: store.t(.iosReconnectNow),
                action: { Task { await store.resumeFromBackground() } }
            )
        case .authRequired:
            bannerPill(
                color: .orange,
                text: store.t(.statusAuthRequired),
                actionTitle: store.t(.pairAndConnect),
                action: onOpenPairing
            )
        default:
            EmptyView()
        }
    }

    private func bannerPill(color: Color, text: String, actionTitle: String?, action: (() -> Void)?) -> some View {
        HStack(spacing: 8) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text(text)
                .font(.system(size: 12))
                .lineLimit(1)
            Spacer()
            if let actionTitle, let action {
                Button(actionTitle, action: action)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(IOSTheme.accent(colorScheme))
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 7)
        .background(color.opacity(0.1))
    }

    private var noHostEmptyView: some View {
        VStack(spacing: 16) {
            Spacer()
            IOSBrandMarkView(size: 64)
            Text(store.t(.iosNoHostTitle))
                .font(.system(size: 20, weight: .bold))
            Text(store.t(.iosNoHostSubtitle))
                .font(.system(size: 14))
                .foregroundStyle(IOSTheme.subtleText(colorScheme))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
            Button {
                IOSHaptics.impact(.medium)
                onOpenPairing()
            } label: {
                Label(store.t(.iosScanQrTitle), systemImage: "qrcode.viewfinder")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 20)
                    .padding(.vertical, 12)
                    .background(Capsule().fill(IOSTheme.accent(colorScheme)))
            }
            .buttonStyle(.plain)
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var emptyConversationView: some View {
        let entityName = store.selectedEntity?.name ?? store.t(.appName)
        return VStack(spacing: 18) {
            Spacer(minLength: 56)
            if let entity = store.selectedEntity {
                IOSEntityAvatarView(
                    entity: entity,
                    client: store.currentAPIClient(),
                    imageCache: imageCache,
                    size: 64,
                    reloadToken: store.connectionStatus == .live ? 1 : 0
                )
            } else {
                IOSBrandMarkView(size: 64)
            }

            VStack(spacing: 6) {
                Text(store.t(.iosEmptyGreeting, vars: ["name": entityName]))
                    .font(.system(size: 22, weight: .bold))
                    .multilineTextAlignment(.center)
                if let role = store.selectedEntity?.role, !role.isEmpty {
                    Text(role)
                        .font(.system(size: 15))
                        .foregroundStyle(IOSTheme.subtleText(colorScheme))
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 24)
                }
            }

            VStack(spacing: 10) {
                ForEach([store.t(.iosStarterChip1), store.t(.iosStarterChip2), store.t(.iosStarterChip3)], id: \.self) { prompt in
                    Button {
                        IOSHaptics.impact(.light)
                        onStarterPrompt(prompt)
                    } label: {
                        HStack {
                            Text(prompt)
                                .font(.system(size: 15, weight: .medium))
                            Spacer()
                            Image(systemName: "arrow.up.right")
                                .font(.system(size: 12.5, weight: .semibold))
                                .foregroundStyle(IOSTheme.subtleText(colorScheme))
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 13)
                        .background(
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .fill(IOSTheme.elevatedSurface(colorScheme))
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 1)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.top, 10)
            .padding(.horizontal, 8)
            Spacer(minLength: 28)
        }
        .frame(maxWidth: .infinity)
    }

    private var queuedRunsBar: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(store.t(.queuedMessagesHeader, vars: ["n": "\(queuedRuns.count)"]))
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(IOSTheme.subtleText(colorScheme))

            ForEach(queuedRuns) { run in
                HStack(spacing: 8) {
                    Image(systemName: "clock")
                        .font(.system(size: 12))
                        .foregroundStyle(.orange)
                    Text(store.previewText(for: run))
                        .font(.system(size: 13))
                        .lineLimit(1)
                    Spacer()
                    Button(store.t(.sendImmediately)) {
                        IOSHaptics.impact(.medium)
                        Task { await store.sendQueuedRunImmediately(runId: run.runId, threadId: threadId) }
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(IOSTheme.accent(colorScheme))

                    Button {
                        Task { await store.cancelRun(run.runId) }
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 14))
                            .foregroundStyle(IOSTheme.subtleText(colorScheme))
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(IOSTheme.elevatedSurface(colorScheme))
                )
            }
        }
    }
}

private struct IOSMessageRow: View {
    let message: ChatMessage
    var dayBoundaryTick: Int = 0
    @Bindable var store: AppStore
    let imageCache: IOSImageCache
    let isGroupChat: Bool

    @Environment(\.colorScheme) private var colorScheme
    @State private var showReasoning = false
    @State private var showRoutingSteps = false

    private var displayTime: String {
        let _ = dayBoundaryTick
        return ChatTimestampFormatter.formatMessageTime(
            iso: message.createdAt,
            fallback: message.time,
            language: store.language
        )
    }

    var body: some View {
        if message.isRoutingTrace {
            routingTraceCard
        } else if message.isUser {
            userBubble
        } else {
            assistantEditorialRow
        }
    }

    private var userBubble: some View {
        HStack {
            Spacer(minLength: 56)
            VStack(alignment: .trailing, spacing: 4) {
                VStack(alignment: .trailing, spacing: 8) {
                    if !message.attachments.isEmpty {
                        attachmentStrip(message.attachments, alignTrailing: true)
                    }
                    if !message.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Text(message.text)
                            .font(.system(size: store.fontSize.iosBodySize))
                            .lineSpacing(store.fontSize.iosLineSpacing)
                            .foregroundStyle(IOSTheme.userBubbleText(colorScheme))
                            .textSelection(.enabled)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 11)
                            .background(
                                RoundedRectangle(cornerRadius: 20, style: .continuous)
                                    .fill(IOSTheme.userBubble(colorScheme))
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: 20, style: .continuous)
                                    .strokeBorder(IOSTheme.userBubbleBorder(colorScheme), lineWidth: 0.75)
                            )
                    }
                }
                .contextMenu {
                    Button {
                        UIPasteboard.general.string = message.text
                        store.showToast(store.t(.iosCopiedToast))
                    } label: {
                        Label(store.t(.copy), systemImage: "doc.on.doc")
                    }
                }

                if !displayTime.isEmpty {
                    Text(displayTime)
                        .font(.system(size: 11.5).monospacedDigit())
                        .foregroundStyle(IOSTheme.subtleText(colorScheme))
                        .padding(.trailing, 4)
                }
            }
        }
    }

    private func isConcisePlainReply(_ trimmed: String) -> Bool {
        guard !trimmed.isEmpty,
              trimmed.count < 180,
              message.attachments.isEmpty,
              message.meta?.reasoning?.hasVisibleDetails != true else { return false }
        let lineCount = trimmed.components(separatedBy: .newlines).count
        guard lineCount <= 3 else { return false }
        if trimmed.contains("```") || trimmed.contains("|") || trimmed.contains("#") { return false }
        for line in trimmed.components(separatedBy: .newlines) {
            let l = line.trimmingCharacters(in: .whitespaces)
            if l.hasPrefix("- ") || l.hasPrefix("* ") || l.hasPrefix("> ") { return false }
        }
        return true
    }

    private var assistantEditorialRow: some View {
        let sender = store.entity(for: message.senderId) ?? store.selectedEntity
        let trimmedText = message.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let useCompactBubble = isConcisePlainReply(trimmedText)

        return VStack(alignment: .leading, spacing: 10) {
            if isGroupChat, let sender {
                HStack(spacing: 8) {
                    IOSEntityAvatarView(
                        entity: sender,
                        client: store.currentAPIClient(),
                        imageCache: imageCache,
                        size: 24,
                        reloadToken: store.connectionStatus == .live ? 1 : 0
                    )
                    Text(sender.name)
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(Color(hex: sender.color))
                }
            }

            if let reasoning = message.meta?.reasoning, reasoning.hasVisibleDetails {
                reasoningDisclosure(reasoning)
            }

            if !message.attachments.isEmpty {
                attachmentStrip(message.attachments, alignTrailing: false)
            }

            if !trimmedText.isEmpty {
                if useCompactBubble {
                    HStack {
                        Text(trimmedText)
                            .font(.system(size: store.fontSize.iosBodySize))
                            .lineSpacing(store.fontSize.iosLineSpacing)
                            .textSelection(.enabled)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 11)
                            .background(
                                RoundedRectangle(cornerRadius: 20, style: .continuous)
                                    .fill(IOSTheme.assistantBubble(colorScheme))
                            )
                        Spacer(minLength: 48)
                    }
                } else {
                    IOSMarkdownView(
                        text: message.text,
                        fontSize: store.fontSize,
                        client: store.currentAPIClient(),
                        imageCache: imageCache,
                        onOpenImage: { path in store.lightboxImagePath = path },
                        onCopied: { store.showToast(store.t(.iosCopiedToast)) }
                    )
                }
            }

            let metaParts: [String] = {
                var parts: [String] = []
                if let m = message.meta?.reasoning?.model, !m.isEmpty {
                    parts.append(AcpModelCatalog.displayLabel(for: m))
                }
                if let ms = message.meta?.reasoning?.durationMs, ms > 0 {
                    parts.append(String(format: "%.1fs", Double(ms) / 1000.0))
                }
                if !displayTime.isEmpty {
                    parts.append(displayTime)
                }
                return parts
            }()
            if !metaParts.isEmpty {
                Text(metaParts.joined(separator: " · "))
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(IOSTheme.subtleText(colorScheme))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contextMenu {
            Button {
                UIPasteboard.general.string = message.text
                store.showToast(store.t(.iosCopiedToast))
            } label: {
                Label(store.t(.copy), systemImage: "doc.on.doc")
            }
        }
    }

    @ViewBuilder
    private func reasoningDisclosure(_ reasoning: ReasoningMeta) -> some View {
        let tools = reasoning.allToolCalls
        let summaryLabel = tools.isEmpty
            ? store.t(.thinkingTitle)
            : "\(store.t(.thinkingTitle)) · \(store.t(.stepsCount, vars: ["n": "\(tools.count)"]))"

        DisclosureGroup(isExpanded: $showReasoning) {
            VStack(alignment: .leading, spacing: 6) {
                if let thought = reasoning.thinking, !thought.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    Text(thought)
                        .font(.system(size: 12))
                        .foregroundStyle(.secondary)
                        .textSelection(.enabled)
                }
                ForEach(Array(tools.enumerated()), id: \.offset) { _, tc in
                    HStack(spacing: 6) {
                        Image(systemName: tc.isError ? "exclamationmark.triangle.fill" : (tc.isRunning ? "gearshape.2" : "checkmark.circle.fill"))
                            .font(.system(size: 11))
                            .foregroundStyle(tc.isError ? .red : (tc.isRunning ? .orange : .green))
                        Text(tc.displayLabel)
                            .font(.system(size: 11.5, design: .monospaced))
                            .lineLimit(2)
                    }
                }
            }
            .padding(.top, 4)
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "sparkles")
                    .font(.system(size: 11))
                    .foregroundStyle(IOSTheme.accent(colorScheme))
                Text(summaryLabel)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(IOSTheme.subtleText(colorScheme))
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(IOSTheme.elevatedSurface(colorScheme))
        )
    }

    private var routingTraceCard: some View {
        let steps = message.meta?.steps ?? []
        return DisclosureGroup(isExpanded: $showRoutingSteps) {
            VStack(alignment: .leading, spacing: 5) {
                ForEach(Array(steps.enumerated()), id: \.offset) { _, step in
                    HStack(spacing: 6) {
                        Image(systemName: step.isError ? "xmark.circle.fill" : (step.isDone ? "checkmark.circle.fill" : "clock"))
                            .font(.system(size: 11))
                            .foregroundStyle(step.isError ? .red : (step.isDone ? .green : .orange))
                        Text(step.label ?? "Step")
                            .font(.system(size: 12))
                        Spacer()
                    }
                }
            }
            .padding(.top, 4)
        } label: {
            HStack(spacing: 7) {
                Image(systemName: "arrow.triangle.branch")
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundStyle(IOSTheme.accent(colorScheme))
                Text(message.meta?.summaryTitle ?? message.text)
                    .font(.system(size: 12.5, weight: .medium))
                    .lineLimit(1)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(IOSTheme.elevatedSurface(colorScheme))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 1)
        )
    }

    @ViewBuilder
    private func attachmentStrip(_ attachments: [AttachmentItem], alignTrailing: Bool) -> some View {
        HStack {
            if alignTrailing { Spacer(minLength: 0) }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(attachments) { att in
                        if att.isImage {
                            IOSMediaThumbnailView(
                                absPath: att.path,
                                client: store.currentAPIClient(),
                                imageCache: imageCache,
                                onTap: { store.lightboxImagePath = att.path }
                            )
                        } else {
                            HStack(spacing: 6) {
                                Image(systemName: "doc.fill")
                                    .font(.system(size: 12))
                                    .foregroundStyle(IOSTheme.accent(colorScheme))
                                Text(att.name)
                                    .font(.system(size: 12, weight: .medium))
                                    .lineLimit(1)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 7)
                            .background(
                                RoundedRectangle(cornerRadius: 10, style: .continuous)
                                    .fill(IOSTheme.elevatedSurface(colorScheme))
                            )
                        }
                    }
                }
            }
        }
    }
}

private struct IOSLiveRunCard: View {
    let run: ActiveRun
    @Bindable var store: AppStore
    let imageCache: IOSImageCache

    @Environment(\.colorScheme) private var colorScheme
    @State private var showTools = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 7) {
                ProgressView()
                    .scaleEffect(0.75)
                Text(run.botName ?? store.selectedEntity?.name ?? "Assistant")
                    .font(.system(size: 12.5, weight: .semibold))
                Text("· \(run.label ?? store.t(.thinkingLive))")
                    .font(.system(size: 12))
                    .foregroundStyle(IOSTheme.subtleText(colorScheme))
                Spacer()
            }

            if !run.toolCalls.isEmpty || !run.thinking.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                DisclosureGroup(isExpanded: $showTools) {
                    VStack(alignment: .leading, spacing: 5) {
                        if !run.thinking.isEmpty {
                            Text(run.thinking)
                                .font(.system(size: 12))
                                .foregroundStyle(.secondary)
                        }
                        ForEach(Array(run.toolCalls.enumerated()), id: \.offset) { _, tc in
                            HStack(spacing: 6) {
                                Image(systemName: tc.isRunning ? "gearshape.2" : "checkmark.circle.fill")
                                    .font(.system(size: 11))
                                    .foregroundStyle(tc.isRunning ? .orange : .green)
                                Text(tc.displayLabel)
                                    .font(.system(size: 11.5, design: .monospaced))
                                    .lineLimit(1)
                            }
                        }
                    }
                    .padding(.top, 4)
                } label: {
                    Text(run.toolCalls.isEmpty ? store.t(.thinkingLive) : store.t(.stepsCount, vars: ["n": "\(run.toolCalls.count)"]))
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(IOSTheme.subtleText(colorScheme))
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(IOSTheme.elevatedSurface(colorScheme))
                )
            }

            if !run.partialText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                IOSMarkdownView(
                    text: run.partialText,
                    fontSize: store.fontSize,
                    client: store.currentAPIClient(),
                    imageCache: imageCache,
                    onOpenImage: { path in store.lightboxImagePath = path },
                    onCopied: { store.showToast(store.t(.iosCopiedToast)) }
                )
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Sticky permission approval cards rendered directly above the floating composer.
struct IOSPermissionBannerStack: View {
    @Bindable var store: AppStore
    let threadId: String

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let perms = store.pendingPermissions(for: threadId)
        if !perms.isEmpty {
            VStack(spacing: 8) {
                ForEach(perms) { perm in
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 6) {
                            Image(systemName: "shield.lefthalf.filled")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(.orange)
                            Text(perm.displayTitle)
                                .font(.system(size: 13, weight: .semibold))
                                .lineLimit(2)
                            Spacer()
                            if let bot = perm.botName, !bot.isEmpty {
                                Text(bot)
                                    .font(.system(size: 11))
                                    .foregroundStyle(IOSTheme.subtleText(colorScheme))
                            }
                        }

                        if let raw = perm.toolCall?.rawInputText, !raw.isEmpty {
                            Text(raw)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(.secondary)
                                .lineLimit(3)
                                .padding(8)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(
                                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                                        .fill(IOSTheme.codeBackground(colorScheme))
                                )
                        }

                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(perm.options) { opt in
                                    Button {
                                        IOSHaptics.notify(opt.isDestructiveOrReject ? .warning : .success)
                                        Task {
                                            await store.resolvePermission(
                                                id: perm.id,
                                                optionId: opt.optionId,
                                                cancelled: opt.isDestructiveOrReject,
                                                remember: opt.isAlwaysAllow,
                                                scope: "global"
                                            )
                                        }
                                    } label: {
                                        Text(opt.name)
                                            .font(.system(size: 12.5, weight: .semibold))
                                            .foregroundStyle(opt.isDestructiveOrReject ? Color.red : .white)
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 7)
                                            .background(
                                                Capsule()
                                                    .fill(
                                                        opt.isDestructiveOrReject
                                                            ? Color.red.opacity(0.14)
                                                            : (opt.isAlwaysAllow ? Color.green : IOSTheme.accent(colorScheme))
                                                    )
                                            )
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }
                    .padding(12)
                    .background(
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .fill(IOSTheme.elevatedSurface(colorScheme))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .strokeBorder(Color.orange.opacity(0.45), lineWidth: 1)
                    )
                    .shadow(color: .black.opacity(0.16), radius: 8, y: 2)
                }
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 6)
        }
    }
}
