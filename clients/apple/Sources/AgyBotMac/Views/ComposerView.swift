import SwiftUI
import AppKit
import UniformTypeIdentifiers
import AgyBotCore

/// Grok-style two-row floating composer card:
/// - Row 1: true auto-growing text input (compact single line by default, grows up to 6 lines)
/// - Row 2: cleanly aligned bottom action toolbar (Attach, `/` Commands, `@` Mention, Send / Stop)
struct ComposerView: View {
    @Bindable var store: AppStore
    let entity: Entity

    @Environment(\.colorScheme) private var colorScheme
    @State private var mentionQuery: String?
    @State private var slashQuery: String?
    @State private var selectedPopupIndex: Int = 0
    @State private var editorHeight: CGFloat = 28
    @State private var showContextPopover: Bool = false
    @State private var speech = SpeechInputManager()

    private var isRecordingHere: Bool {
        speech.isRecording && speech.recordingThreadId == entity.id
    }

    private var activeRunId: String? {
        store.activeRunIdByThread[entity.id]
    }

    private var draftBinding: Binding<String> {
        Binding(
            get: { store.composerDrafts[entity.id] ?? "" },
            set: { newVal in
                store.composerDrafts[entity.id] = newVal
                updatePopups(for: newVal)
            }
        )
    }

    private var slashCandidates: [SlashCommand] {
        guard let q = slashQuery else { return [] }
        return SlashCommandCatalog.matching(
            query: q,
            entityKind: entity.kind,
            hasActiveRun: activeRunId != nil
        )
    }

    private var mentionCandidates: [Entity] {
        guard let q = mentionQuery else { return [] }
        let pool: [Entity]
        if entity.kind == .group {
            pool = entity.members.compactMap { store.entity(for: $0) }
        } else {
            pool = store.entities.filter { $0.kind != .group }
        }
        if q.isEmpty { return pool }
        let lower = q.lowercased()
        return pool.filter {
            $0.name.lowercased().contains(lower) || $0.id.lowercased().contains(lower)
        }
    }

    private var isPopupVisible: Bool {
        (slashQuery != nil && !slashCandidates.isEmpty) || (mentionQuery != nil && !mentionCandidates.isEmpty)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !store.pendingAttachments.isEmpty || store.isUploadingAttachment {
                pendingAttachmentsBar
            }

            // Grok-style unified rounded input card
            VStack(alignment: .leading, spacing: 6) {
                ZStack(alignment: .topLeading) {
                    if (store.composerDrafts[entity.id] ?? "").isEmpty {
                        Text(placeholderText)
                            .font(.system(size: CGFloat(store.fontSize.bodySize)))
                            .foregroundStyle(Color(nsColor: .placeholderTextColor))
                            .padding(.top, 4)
                            .padding(.leading, 3)
                            .allowsHitTesting(false)
                    }
                    PasteableTextEditor(
                        text: draftBinding,
                        measuredHeight: $editorHeight,
                        fontSize: CGFloat(store.fontSize.bodySize),
                        hasActivePopup: isPopupVisible,
                        onMoveSelection: { delta in
                            movePopupSelection(by: delta)
                        },
                        onDismissPopup: {
                            slashQuery = nil
                            mentionQuery = nil
                        },
                        onSubmit: {
                            handleSubmitAction(mode: .queue)
                        },
                        onSubmitImmediate: {
                            handleSubmitAction(mode: .interrupt)
                        },
                        onPasteImage: { data, filename, mime in
                            Task { await store.uploadAttachment(data: data, filename: filename, mimeType: mime) }
                        },
                        onPasteFiles: { urls in
                            handleFileURLs(urls)
                        }
                    )
                    .frame(height: editorHeight)
                }
                .padding(.horizontal, 12)
                .padding(.top, 10)

                // Cleanly aligned bottom toolbar row
                HStack(spacing: 6) {
                    toolbarIconButton(
                        systemName: "paperclip",
                        help: store.t(.attachFiles)
                    ) {
                        openFilePicker()
                    }

                    toolbarIconButton(
                        systemName: "slash.circle",
                        help: store.t(.slashCommandsHint),
                        isActive: slashQuery != nil
                    ) {
                        if slashQuery != nil {
                            slashQuery = nil
                        } else {
                            store.composerDrafts[entity.id] = "/"
                            slashQuery = "/"
                            mentionQuery = nil
                            selectedPopupIndex = 0
                        }
                    }

                    if entity.kind == .group {
                        toolbarIconButton(
                            systemName: "at",
                            help: "@ Mention",
                            isActive: mentionQuery != nil
                        ) {
                            let cur = store.composerDrafts[entity.id] ?? ""
                            let prefix = cur.isEmpty || cur.hasSuffix(" ") ? cur : "\(cur) "
                            store.composerDrafts[entity.id] = "\(prefix)@"
                            mentionQuery = ""
                            slashQuery = nil
                            selectedPopupIndex = 0
                        }
                    } else if let ctx = store.contextUsage(for: entity) {
                        contextUsagePill(ctx)
                    }

                    Spacer()

                    voiceInputButton

                    if !canSend, let runId = activeRunId {
                        Button {
                            Task { await store.cancelRun(runId) }
                        } label: {
                            Image(systemName: "stop.fill")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 28, height: 28)
                                .background(Circle().fill(Color.red.opacity(0.9)))
                        }
                        .buttonStyle(.plain)
                        .help(store.t(.stop))
                    } else if canSend, activeRunId != nil {
                        HStack(spacing: 6) {
                            Button {
                                handleSubmitAction(mode: .queue)
                            } label: {
                                HStack(spacing: 4) {
                                    Image(systemName: "clock")
                                        .font(.system(size: 11, weight: .medium))
                                    Text(store.t(.queueMessage))
                                        .font(.system(size: 11.5, weight: .medium))
                                }
                                .foregroundStyle(.primary)
                                .padding(.horizontal, 10)
                                .frame(height: 28)
                                .background(
                                    Capsule().fill(Color.primary.opacity(0.07))
                                )
                                .overlay(
                                    Capsule().strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.7)
                                )
                            }
                            .buttonStyle(.plain)
                            .disabled(store.isSending)
                            .help(store.t(.queueMessageTooltip))

                            Button {
                                handleSubmitAction(mode: .interrupt)
                            } label: {
                                HStack(spacing: 4) {
                                    Image(systemName: "bolt.fill")
                                        .font(.system(size: 10.5, weight: .semibold))
                                    Text(store.t(.sendImmediately))
                                        .font(.system(size: 11.5, weight: .semibold))
                                }
                                .foregroundStyle(.white)
                                .padding(.horizontal, 11)
                                .frame(height: 28)
                                .background(Capsule().fill(AgyTheme.accent(colorScheme)))
                            }
                            .buttonStyle(.plain)
                            .disabled(store.isSending)
                            .help(store.t(.sendImmediatelyTooltip))
                        }
                    } else {
                        Button {
                            handleSubmitAction(mode: .queue)
                        } label: {
                            Image(systemName: "arrow.up")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(canSend ? sendIconColor : Color.secondary.opacity(0.5))
                                .frame(width: 28, height: 28)
                                .background(
                                    Circle().fill(
                                        canSend
                                            ? sendButtonFill
                                            : Color.primary.opacity(0.08)
                                    )
                                )
                        }
                        .buttonStyle(.plain)
                        .disabled(!canSend || store.isSending)
                        .help(store.t(.send))
                    }
                }
                .padding(.horizontal, 10)
                .padding(.bottom, 8)
            }
            .background(
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(AgyTheme.composerSurface(colorScheme))
            )
            .overlay(
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .strokeBorder(
                        isRecordingHere ? Color.red.opacity(0.55) : AgyTheme.hairline(colorScheme),
                        lineWidth: isRecordingHere ? 1.25 : 0.9
                    )
            )
            .shadow(color: .black.opacity(colorScheme == .dark ? 0.22 : 0.05), radius: 8, y: 2)
        }
        .overlay(alignment: .topLeading) {
            if slashQuery != nil && !slashCandidates.isEmpty {
                slashCommandPopover
                    .alignmentGuide(.top) { d in d[.bottom] + 8 }
            } else if mentionQuery != nil && !mentionCandidates.isEmpty {
                mentionPopover
                    .alignmentGuide(.top) { d in d[.bottom] + 8 }
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 8)
        .padding(.bottom, 14)
        .background(AgyTheme.canvasBackground(colorScheme))
        .onChange(of: entity.id) { _, _ in
            if speech.isRecording {
                speech.stop()
            }
            slashQuery = nil
            mentionQuery = nil
            selectedPopupIndex = 0
        }
        .onDisappear {
            if speech.isRecording {
                speech.stop()
            }
        }
    }

    private var sendButtonFill: Color {
        colorScheme == .dark ? Color.white : Color(hex: "#0F172A")
    }

    private var sendIconColor: Color {
        colorScheme == .dark ? Color(hex: "#0C1017") : Color.white
    }

    private func contextRingColor(for percent: Double) -> Color {
        if percent >= 80 { return .red }
        if percent >= 60 { return .orange }
        return AgyTheme.accent(colorScheme)
    }

    private func contextUsagePill(_ ctx: ContextUsageInfo) -> some View {
        let ringColor = contextRingColor(for: ctx.percent)
        let isEstimated = ctx.source == "estimated"
        let pctLabel: String = {
            if ctx.used > 0 && ctx.percent < 1.0 { return "<1%" }
            return "\(Int(ctx.percent.rounded()))%"
        }()
        let usedText = (isEstimated ? "~" : "") + ContextUsageInfo.formatTokens(ctx.used)
        let helpSuffix = isEstimated ? " (\(store.t(.contextEstimatedTag)))" : ""

        return Button {
            showContextPopover.toggle()
        } label: {
            HStack(spacing: 5) {
                ZStack {
                    Circle()
                        .stroke(Color.primary.opacity(0.16), lineWidth: 2)
                    Circle()
                        .trim(from: 0, to: ctx.used > 0 ? max(0.04, ctx.fraction) : 0)
                        .stroke(ringColor, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                }
                .frame(width: 13, height: 13)

                Text(pctLabel)
                    .font(.system(size: 11, weight: .medium, design: .monospaced))
                    .foregroundStyle(ctx.percent >= 60 ? ringColor : .secondary)
            }
            .padding(.horizontal, 8)
            .frame(height: 28)
            .background(
                Capsule().fill(
                    showContextPopover
                        ? AgyTheme.accent(colorScheme).opacity(0.14)
                        : Color.primary.opacity(0.055)
                )
            )
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .help("\(store.t(.contextUsageTitle)): \(usedText) / \(ContextUsageInfo.formatTokens(ctx.windowSize))\(helpSuffix)")
        .popover(isPresented: $showContextPopover, arrowEdge: .top) {
            contextUsagePopover(ctx)
        }
    }

    private func contextUsagePopover(_ ctx: ContextUsageInfo) -> some View {
        let ringColor = contextRingColor(for: ctx.percent)
        let isEstimated = ctx.source == "estimated"
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Text(store.t(.contextUsageTitle))
                    .font(.system(size: 12.5, weight: .semibold))
                if isEstimated {
                    Text(store.t(.contextEstimatedTag))
                        .font(.system(size: 9.5, weight: .semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 5)
                        .padding(.vertical, 1.5)
                        .background(
                            Capsule().fill(Color.primary.opacity(0.08))
                        )
                }
                Spacer()
                Text(String(format: "%.1f%%", ctx.percent))
                    .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                    .foregroundStyle(ringColor)
            }

            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule()
                        .fill(Color.primary.opacity(0.1))
                    Capsule()
                        .fill(ringColor)
                        .frame(width: max(ctx.used > 0 ? 4 : 0, geo.size.width * ctx.fraction))
                }
            }
            .frame(height: 6)

            VStack(alignment: .leading, spacing: 5) {
                contextMetricRow(
                    store.t(.contextUsedLabel),
                    value: (isEstimated ? "~" : "") + ContextUsageInfo.formatTokens(ctx.used)
                )
                contextMetricRow(store.t(.contextWindowLabel), value: ContextUsageInfo.formatTokens(ctx.windowSize))
                if ctx.cacheReadTokens > 0 {
                    contextMetricRow(store.t(.contextCacheLabel), value: ContextUsageInfo.formatTokens(ctx.cacheReadTokens))
                }
                if let convId = entity.agyConversationId, !convId.isEmpty {
                    HStack {
                        Text(store.t(.contextSessionIdLabel))
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                        Spacer()
                        Button {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(convId, forType: .string)
                            store.showToast(store.t(.copied))
                        } label: {
                            HStack(spacing: 4) {
                                Text(String(convId.prefix(10)) + "…")
                                    .font(.system(size: 10.5, design: .monospaced))
                                Image(systemName: "doc.on.doc")
                                    .font(.system(size: 9.5))
                            }
                            .foregroundStyle(.secondary)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            Divider()

            Button {
                showContextPopover = false
                Task { await store.startNewSession(for: entity.id) }
            } label: {
                HStack {
                    Image(systemName: "plus.bubble")
                    Text(store.t(.contextStartNewBtn))
                }
                .font(.system(size: 11.5, weight: .medium))
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
        }
        .padding(12)
        .frame(width: 268)
    }

    private func contextMetricRow(_ label: String, value: String) -> some View {
        HStack {
            Text(label)
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
            Spacer()
            Text(value)
                .font(.system(size: 11.5, weight: .medium, design: .monospaced))
                .foregroundStyle(.primary)
        }
    }

    private var voiceInputButton: some View {
        let resolvedLocaleId = store.speechLocale.resolvedLocaleIdentifier(uiLanguage: store.language)
        let speechBadge = store.speechLocale.shortBadge(uiLanguage: store.language)

        return HStack(spacing: 4) {
            if !isRecordingHere {
                Menu {
                    ForEach(SpeechLocale.allCases) { loc in
                        Button {
                            store.speechLocale = loc
                        } label: {
                            HStack {
                                Text(loc == .auto ? "\(store.t(.voiceLocaleAuto)) (\(loc.shortBadge(uiLanguage: store.language)))" : loc.nativeDisplayName)
                                if store.speechLocale == loc {
                                    Image(systemName: "checkmark")
                                }
                            }
                        }
                    }
                } label: {
                    Text(speechBadge)
                        .font(.system(size: 10.5, weight: .semibold, design: .rounded))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 6)
                        .frame(height: 24)
                        .background(Capsule().fill(Color.primary.opacity(0.055)))
                        .contentShape(Capsule())
                }
                .menuStyle(.borderlessButton)
                .menuIndicator(.hidden)
                .fixedSize()
                .help(store.t(.voiceLocaleSwitchTooltip))
            }

            Button {
                if isRecordingHere {
                    speech.stop()
                } else {
                    let targetId = entity.id
                    speech.toggle(
                        threadId: targetId,
                        currentDraft: store.composerDrafts[targetId] ?? "",
                        localeIdentifier: resolvedLocaleId,
                        localeUnavailableMessage: store.t(.voiceLocaleUnavailable, vars: ["locale": resolvedLocaleId]),
                        permissionDeniedMessage: store.t(.voicePermissionDenied),
                        noMicrophoneMessage: store.t(.voiceNoMicrophoneDevice),
                        onDraftUpdated: { updated in
                            store.composerDrafts[targetId] = updated
                            updatePopups(for: updated)
                        },
                        onError: { errMsg in
                            store.showToast(errMsg)
                        }
                    )
                }
            } label: {
                if isRecordingHere {
                    HStack(spacing: 5) {
                        Circle()
                            .fill(Color.white)
                            .frame(width: 6, height: 6)
                        Text(speechBadge)
                            .font(.system(size: 10, weight: .bold, design: .rounded))
                            .foregroundStyle(.white.opacity(0.95))
                            .padding(.horizontal, 4)
                            .padding(.vertical, 1)
                            .background(Capsule().fill(Color.white.opacity(0.22)))
                        Text(speech.elapsedSeconds > 0 ? speech.formattedDuration : store.t(.voiceListeningHint))
                            .font(.system(size: 11, weight: .semibold, design: .monospaced))
                            .foregroundStyle(.white)
                        Image(systemName: "stop.fill")
                            .font(.system(size: 9, weight: .bold))
                            .foregroundStyle(.white.opacity(0.92))
                    }
                    .padding(.horizontal, 10)
                    .frame(height: 28)
                    .background(Capsule().fill(Color.red.opacity(0.9)))
                    .contentShape(Capsule())
                } else {
                    Image(systemName: "mic")
                        .font(.system(size: 13.5, weight: .medium))
                        .foregroundStyle(.secondary)
                        .frame(width: 28, height: 28)
                        .background(Circle().fill(Color.primary.opacity(0.055)))
                        .contentShape(Circle())
                }
            }
            .buttonStyle(.plain)
            .help(isRecordingHere ? store.t(.voiceStopTooltip) : "\(store.t(.voiceInputTooltip)) (\(resolvedLocaleId))")
        }
    }

    private func toolbarIconButton(
        systemName: String,
        help: String,
        isActive: Bool = false,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: systemName)
                .font(.system(size: 13.5, weight: .medium))
                .foregroundStyle(isActive ? AgyTheme.accent(colorScheme) : .secondary)
                .frame(width: 28, height: 28)
                .background(
                    Circle().fill(
                        isActive ? AgyTheme.accent(colorScheme).opacity(0.14) : Color.primary.opacity(0.055)
                    )
                )
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .help(help)
    }

    private var canSend: Bool {
        let txt = (store.composerDrafts[entity.id] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return !txt.isEmpty || !store.pendingAttachments.isEmpty
    }

    private var placeholderText: String {
        switch entity.kind {
        case .chief: return store.t(.composerChiefPlaceholder)
        case .group: return store.t(.composerGroupPlaceholder, vars: ["name": entity.name])
        case .bot: return store.t(.composerBotPlaceholder, vars: ["name": entity.name])
        }
    }

    // MARK: - Slash Command Palette (`/`)

    private var slashCommandPopover: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(store.t(.slashCommandsHint))
                    .font(.system(size: 10.5, weight: .semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                Text("↑↓ · Enter · Esc")
                    .font(.system(size: 10, design: .monospaced))
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 10)
            .padding(.top, 5)
            .padding(.bottom, 3)

            ForEach(Array(slashCandidates.enumerated()), id: \.element.id) { idx, cmd in
                let highlighted = idx == min(selectedPopupIndex, max(0, slashCandidates.count - 1))
                Button {
                    triggerSlashCommand(cmd)
                } label: {
                    HStack(spacing: 10) {
                        Image(systemName: cmd.iconName)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(highlighted ? .white : AgyTheme.accent(colorScheme))
                            .frame(width: 24, height: 24)
                            .background(
                                RoundedRectangle(cornerRadius: 6, style: .continuous)
                                    .fill(highlighted ? Color.white.opacity(0.2) : AgyTheme.accent(colorScheme).opacity(0.12))
                            )
                        VStack(alignment: .leading, spacing: 1) {
                            HStack(spacing: 6) {
                                Text(cmd.trigger)
                                    .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                                Text(store.t(cmd.titleKey))
                                    .font(.system(size: 12, weight: .medium))
                                    .opacity(0.9)
                            }
                            Text(store.t(cmd.subtitleKey))
                                .font(.system(size: 11))
                                .foregroundStyle(highlighted ? Color.white.opacity(0.85) : .secondary)
                                .lineLimit(1)
                        }
                        Spacer()
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(highlighted ? AgyTheme.accent(colorScheme) : Color.clear)
                    )
                    .foregroundStyle(highlighted ? Color.white : Color.primary)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(5)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(.regularMaterial)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.8)
        )
        .shadow(color: .black.opacity(0.16), radius: 12, y: 4)
        .frame(maxWidth: 420)
    }

    // MARK: - Mention Palette (`@`)

    private var mentionPopover: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(Array(mentionCandidates.prefix(6).enumerated()), id: \.element.id) { idx, candidate in
                let highlighted = idx == min(selectedPopupIndex, max(0, min(6, mentionCandidates.count) - 1))
                Button {
                    insertMention(candidate)
                } label: {
                    HStack(spacing: 8) {
                        EntityAvatarView(
                            entity: candidate,
                            allEntities: store.entities,
                            client: store.currentAPIClient(),
                            size: 22
                        )
                        Text(candidate.name)
                            .font(.system(size: 12.5, weight: .medium))
                        Text(candidate.role)
                            .font(.system(size: 11))
                            .foregroundStyle(highlighted ? Color.white.opacity(0.85) : .secondary)
                            .lineLimit(1)
                        Spacer()
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(
                        RoundedRectangle(cornerRadius: 7, style: .continuous)
                            .fill(highlighted ? AgyTheme.accent(colorScheme) : Color.clear)
                    )
                    .foregroundStyle(highlighted ? Color.white : Color.primary)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(4)
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(.regularMaterial)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.75)
        )
        .shadow(color: .black.opacity(0.16), radius: 10, y: 4)
        .frame(maxWidth: 320)
    }

    private var pendingAttachmentsBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(store.pendingAttachments) { att in
                    HStack(spacing: 6) {
                        Image(systemName: att.isImage ? "photo.fill" : "doc.fill")
                            .font(.system(size: 11))
                            .foregroundStyle(AgyTheme.accent(colorScheme))
                        Text(att.name)
                            .font(.system(size: 11.5, weight: .medium))
                            .lineLimit(1)
                            .frame(maxWidth: 140, alignment: .leading)
                        Button {
                            store.removePendingAttachment(id: att.id)
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 12))
                                .foregroundStyle(.secondary)
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 5)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(AgyTheme.elevatedSurface(colorScheme))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.7)
                    )
                }
                if store.isUploadingAttachment {
                    ProgressView()
                        .controlSize(.small)
                        .padding(.horizontal, 6)
                }
            }
        }
    }

    // MARK: - Popup & Submission Logic

    private func updatePopups(for text: String) {
        let trimmedLeading = text.drop(while: { $0 == " " })
        if trimmedLeading.hasPrefix("/") && !trimmedLeading.contains("\n") && !trimmedLeading.contains(" ") {
            slashQuery = String(trimmedLeading)
            mentionQuery = nil
            selectedPopupIndex = 0
            return
        }
        slashQuery = nil

        guard let atIdx = text.lastIndex(of: "@") else {
            mentionQuery = nil
            return
        }
        let after = String(text[text.index(after: atIdx)...])
        if after.contains(" ") || after.contains("\n") {
            mentionQuery = nil
            return
        }
        if atIdx == text.startIndex || text[text.index(before: atIdx)].isWhitespace {
            mentionQuery = after
            selectedPopupIndex = 0
        } else {
            mentionQuery = nil
        }
    }

    private func movePopupSelection(by delta: Int) {
        let count: Int
        if slashQuery != nil && !slashCandidates.isEmpty {
            count = slashCandidates.count
        } else if mentionQuery != nil && !mentionCandidates.isEmpty {
            count = min(6, mentionCandidates.count)
        } else {
            return
        }
        selectedPopupIndex = (selectedPopupIndex + delta + count) % count
    }

    private func handleSubmitAction(mode: MessageSendMode = .queue) {
        if speech.isRecording {
            speech.stop()
        }
        if slashQuery != nil && !slashCandidates.isEmpty {
            let idx = min(selectedPopupIndex, slashCandidates.count - 1)
            triggerSlashCommand(slashCandidates[idx])
            return
        }
        if mentionQuery != nil && !mentionCandidates.isEmpty {
            let capped = Array(mentionCandidates.prefix(6))
            let idx = min(selectedPopupIndex, capped.count - 1)
            insertMention(capped[idx])
            return
        }
        Task { await store.sendCurrentMessage(mode: mode) }
    }

    private func triggerSlashCommand(_ cmd: SlashCommand) {
        slashQuery = nil
        mentionQuery = nil
        selectedPopupIndex = 0
        Task { await store.executeSlashCommand(cmd, in: entity.id) }
    }

    private func insertMention(_ candidate: Entity) {
        var text = store.composerDrafts[entity.id] ?? ""
        if let atIdx = text.lastIndex(of: "@") {
            text = String(text[..<atIdx]) + "@\(candidate.name) "
        } else {
            text += "@\(candidate.name) "
        }
        store.composerDrafts[entity.id] = text
        mentionQuery = nil
        selectedPopupIndex = 0
    }

    private func openFilePicker() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = true
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        if panel.runModal() == .OK {
            handleFileURLs(panel.urls)
        }
    }

    func handleFileURLs(_ urls: [URL]) {
        for url in urls.prefix(5) {
            guard let rawData = try? Data(contentsOf: url), !rawData.isEmpty else { continue }
            let ext = url.pathExtension.lowercased()
            let utType = UTType(filenameExtension: ext)
            let rawMime = utType?.preferredMIMEType ?? "application/octet-stream"
            var uploadData = rawData
            var uploadName = url.lastPathComponent
            var uploadMime = rawMime

            // Transcode Apple-native HEIC/TIFF images or >7.5MB images to JPEG so both cloud ACP & local VLMs accept them
            let isImageUT = utType?.conforms(to: .image) == true
            if isImageUT && (ext == "heic" || ext == "heif" || ext == "tif" || ext == "tiff" || rawData.count > 7_500_000),
               let img = NSImage(data: rawData),
               let tiff = img.tiffRepresentation,
               let rep = NSBitmapImageRep(data: tiff),
               let jpg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.86]),
               !jpg.isEmpty {
                uploadData = jpg
                let stem = url.deletingPathExtension().lastPathComponent
                uploadName = "\(stem).jpg"
                uploadMime = "image/jpeg"
            }

            let finalData = uploadData
            let finalName = uploadName
            let finalMime = uploadMime
            Task { await store.uploadAttachment(data: finalData, filename: finalName, mimeType: finalMime) }
        }
    }
}

/// Auto-growing NSTextView-backed SwiftUI composer with Cmd+V image paste, Enter-to-send & popup arrow navigation.
struct PasteableTextEditor: NSViewRepresentable {
    @Binding var text: String
    @Binding var measuredHeight: CGFloat
    let fontSize: CGFloat
    let hasActivePopup: Bool
    let onMoveSelection: (Int) -> Void
    let onDismissPopup: () -> Void
    let onSubmit: () -> Void
    let onSubmitImmediate: () -> Void
    let onPasteImage: (Data, String, String) -> Void
    let onPasteFiles: ([URL]) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = NSScrollView()
        scroll.hasVerticalScroller = false
        scroll.hasHorizontalScroller = false
        scroll.autohidesScrollers = true
        scroll.drawsBackground = false
        scroll.borderType = .noBorder

        let tv = CustomPasteNSTextView()
        tv.delegate = context.coordinator
        tv.isRichText = false
        tv.allowsUndo = true
        tv.drawsBackground = false
        tv.font = NSFont.systemFont(ofSize: fontSize)
        tv.textColor = .labelColor
        tv.insertionPointColor = .controlAccentColor
        tv.isAutomaticQuoteSubstitutionEnabled = false
        tv.isAutomaticDashSubstitutionEnabled = false
        tv.textContainerInset = NSSize(width: 0, height: 4)
        tv.textContainer?.lineFragmentPadding = 2
        tv.isVerticallyResizable = true
        tv.isHorizontallyResizable = false
        tv.autoresizingMask = [.width]
        tv.textContainer?.widthTracksTextView = true

        tv.onSubmit = { context.coordinator.parent.onSubmit() }
        tv.onSubmitImmediate = { context.coordinator.parent.onSubmitImmediate() }
        tv.onMoveSelection = { delta in context.coordinator.parent.onMoveSelection(delta) }
        tv.onDismissPopup = { context.coordinator.parent.onDismissPopup() }
        tv.onPasteImage = { data, name, mime in context.coordinator.parent.onPasteImage(data, name, mime) }
        tv.onPasteFiles = { urls in context.coordinator.parent.onPasteFiles(urls) }
        tv.hasActivePopup = hasActivePopup

        scroll.documentView = tv
        context.coordinator.scrollView = scroll
        context.coordinator.textView = tv
        context.coordinator.lastText = text
        context.coordinator.lastFontSize = fontSize
        let coord = context.coordinator
        Task { @MainActor [weak coord] in
            coord?.recalculateHeight()
        }
        return scroll
    }

    func updateNSView(_ nsView: NSScrollView, context: Context) {
        context.coordinator.parent = self
        guard let tv = context.coordinator.textView else { return }
        tv.hasActivePopup = hasActivePopup
        var needsRecalc = false
        if context.coordinator.lastFontSize != fontSize {
            context.coordinator.lastFontSize = fontSize
            tv.font = NSFont.systemFont(ofSize: fontSize)
            needsRecalc = true
        }
        if tv.string != text {
            tv.string = text
            context.coordinator.lastText = text
            needsRecalc = true
        }
        if needsRecalc {
            let coord = context.coordinator
            Task { @MainActor [weak coord] in
                coord?.recalculateHeight()
            }
        }
    }

    @MainActor
    final class Coordinator: NSObject, NSTextViewDelegate {
        var parent: PasteableTextEditor
        weak var scrollView: NSScrollView?
        weak var textView: CustomPasteNSTextView?
        var lastText: String = ""
        var lastFontSize: CGFloat = 0

        init(_ parent: PasteableTextEditor) {
            self.parent = parent
        }

        func textDidChange(_ notification: Notification) {
            guard let tv = textView else { return }
            lastText = tv.string
            parent.text = tv.string
            recalculateHeight()
        }

        func recalculateHeight() {
            guard let tv = textView,
                  let lm = tv.layoutManager,
                  let tc = tv.textContainer else { return }
            let width = max(120, (scrollView?.bounds.width ?? tv.bounds.width))
            if abs(tc.containerSize.width - width) > 0.5 {
                tc.containerSize = NSSize(width: width, height: CGFloat.greatestFiniteMagnitude)
            }
            lm.ensureLayout(for: tc)
            let used = lm.usedRect(for: tc).height
            let minH = max(26, ceil(parent.fontSize * 1.45) + 8)
            let maxH: CGFloat = 140
            let nextH = min(maxH, max(minH, ceil(used + tv.textContainerInset.height * 2 + 2)))
            scrollView?.hasVerticalScroller = used + 12 > maxH
            if abs(parent.measuredHeight - nextH) > 0.5 {
                parent.measuredHeight = nextH
            }
        }
    }
}

final class CustomPasteNSTextView: NSTextView {
    var hasActivePopup: Bool = false
    var onMoveSelection: ((Int) -> Void)?
    var onDismissPopup: (() -> Void)?
    var onSubmit: (() -> Void)?
    var onSubmitImmediate: (() -> Void)?
    var onPasteImage: ((Data, String, String) -> Void)?
    var onPasteFiles: (([URL]) -> Void)?

    override func keyDown(with event: NSEvent) {
        if hasMarkedText() {
            super.keyDown(with: event)
            return
        }
        if hasActivePopup {
            if event.keyCode == 126 { // Up Arrow
                onMoveSelection?(-1)
                return
            }
            if event.keyCode == 125 { // Down Arrow
                onMoveSelection?(1)
                return
            }
            if event.keyCode == 53 { // Escape
                onDismissPopup?()
                return
            }
            if event.keyCode == 48 { // Tab selects active item
                onSubmit?()
                return
            }
        }
        if event.keyCode == 36 || event.keyCode == 76 {
            let mods = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
            if mods.isEmpty {
                onSubmit?()
                return
            }
            if mods == [.command] {
                onSubmitImmediate?()
                return
            }
        }
        super.keyDown(with: event)
    }

    override func validateUserInterfaceItem(_ item: any NSValidatedUserInterfaceItem) -> Bool {
        if item.action == #selector(paste(_:)) || item.action == #selector(pasteAsPlainText(_:)) {
            if Self.pasteboardHasAttachableMedia(NSPasteboard.general) {
                return true
            }
        }
        return super.validateUserInterfaceItem(item)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.type == .keyDown,
           window?.firstResponder === self,
           event.modifierFlags.intersection(.deviceIndependentFlagsMask) == .command,
           event.charactersIgnoringModifiers?.lowercased() == "v" {
            if handleClipboardMediaPaste() {
                return true
            }
        }
        return super.performKeyEquivalent(with: event)
    }

    override func paste(_ sender: Any?) {
        if handleClipboardMediaPaste() {
            return
        }
        super.paste(sender)
    }

    override func pasteAsPlainText(_ sender: Any?) {
        if handleClipboardMediaPaste() {
            return
        }
        super.pasteAsPlainText(sender)
    }

    private func handleClipboardMediaPaste() -> Bool {
        let pb = NSPasteboard.general

        if let urls = pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL],
           !urls.isEmpty {
            onPasteFiles?(urls)
            return true
        }

        // Preserve normal rich/plain text paste when the clipboard is copied formatted text (e.g. RTF from Notes/Word)
        let types = Set(pb.types ?? [])
        let hasRtfText = types.contains(.rtf) || types.contains(.rtfd)
        let hasPlainText = !(pb.string(forType: .string)?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
        let stamp = Int(Date().timeIntervalSince1970)

        if !hasRtfText {
            if let pngData = pb.data(forType: .png), !pngData.isEmpty {
                let (payload, ext, mime) = Self.fitImageWithinUploadLimit(pngData, defaultExt: "png", defaultMime: "image/png")
                onPasteImage?(payload, "clipboard-\(stamp).\(ext)", mime)
                return true
            }
            let jpegType = NSPasteboard.PasteboardType("public.jpeg")
            if let jpgData = pb.data(forType: jpegType), !jpgData.isEmpty {
                let (payload, ext, mime) = Self.fitImageWithinUploadLimit(jpgData, defaultExt: "jpg", defaultMime: "image/jpeg")
                onPasteImage?(payload, "clipboard-\(stamp).\(ext)", mime)
                return true
            }
            let webpType = NSPasteboard.PasteboardType("org.webmproject.webp")
            if let webpData = pb.data(forType: webpType), !webpData.isEmpty {
                onPasteImage?(webpData, "clipboard-\(stamp).webp", "image/webp")
                return true
            }
        }

        if !hasPlainText {
            if let tiffData = pb.data(forType: .tiff), !tiffData.isEmpty,
               let rep = NSBitmapImageRep(data: tiffData),
               let encoded = Self.encodeBitmapRep(rep, stamp: stamp) {
                onPasteImage?(encoded.data, encoded.filename, encoded.mimeType)
                return true
            }
            if let image = NSImage(pasteboard: pb),
               let tiff = image.tiffRepresentation,
               let rep = NSBitmapImageRep(data: tiff),
               let encoded = Self.encodeBitmapRep(rep, stamp: stamp) {
                onPasteImage?(encoded.data, encoded.filename, encoded.mimeType)
                return true
            }
        }

        return false
    }

    private static func pasteboardHasAttachableMedia(_ pb: NSPasteboard) -> Bool {
        if let urls = pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL],
           !urls.isEmpty {
            return true
        }
        let types = Set(pb.types ?? [])
        if types.contains(.png)
            || types.contains(.tiff)
            || types.contains(NSPasteboard.PasteboardType("public.jpeg"))
            || types.contains(NSPasteboard.PasteboardType("org.webmproject.webp")) {
            return true
        }
        return NSImage.canInit(with: pb)
    }

    private static func encodeBitmapRep(
        _ rep: NSBitmapImageRep,
        stamp: Int
    ) -> (data: Data, filename: String, mimeType: String)? {
        let maxBytes = 7_500_000
        if let png = rep.representation(using: .png, properties: [:]), !png.isEmpty, png.count <= maxBytes {
            return (png, "clipboard-\(stamp).png", "image/png")
        }
        if let jpg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.86]), !jpg.isEmpty {
            return (jpg, "clipboard-\(stamp).jpg", "image/jpeg")
        }
        if let png = rep.representation(using: .png, properties: [:]), !png.isEmpty {
            return (png, "clipboard-\(stamp).png", "image/png")
        }
        return nil
    }

    private static func fitImageWithinUploadLimit(
        _ data: Data,
        defaultExt: String,
        defaultMime: String
    ) -> (Data, String, String) {
        let maxBytes = 7_500_000
        guard data.count > maxBytes,
              let rep = NSBitmapImageRep(data: data),
              let jpg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.84]),
              !jpg.isEmpty else {
            return (data, defaultExt, defaultMime)
        }
        return (jpg, "jpg", "image/jpeg")
    }
}
