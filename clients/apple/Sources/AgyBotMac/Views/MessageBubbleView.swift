import SwiftUI
import AppKit
import AgyBotCore

struct MessageBubbleView: View {
    let message: ChatMessage
    let threadEntity: Entity
    var dayBoundaryTick: Int = 0
    @Bindable var store: AppStore

    @Environment(\.colorScheme) private var colorScheme
    @State private var reasoningExpanded = false
    @State private var traceExpanded = false
    @State private var isHovering = false

    var body: some View {
        if message.isRoutingTrace {
            routingTraceCard
        } else if message.isUser {
            userMessageRow
        } else {
            botMessageRow
        }
    }

    // MARK: - Timestamp Helpers

    private var displayTime: String {
        let _ = dayBoundaryTick
        return ChatTimestampFormatter.formatMessageTime(
            iso: message.createdAt,
            fallback: message.time,
            language: store.language
        )
    }

    private var fullTimestamp: String? {
        ChatTimestampFormatter.formatFullTimestamp(iso: message.createdAt)
    }

    // MARK: - Snug Grok-Style User Bubble

    private var userMessageRow: some View {
        HStack(alignment: .bottom, spacing: 0) {
            Spacer(minLength: 96)

            VStack(alignment: .trailing, spacing: 3) {
                VStack(alignment: .leading, spacing: 6) {
                    if !message.attachments.isEmpty {
                        attachmentStrip(message.attachments)
                    }

                    if !message.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        MarkdownContentView(
                            text: message.text,
                            fontSize: store.fontSize,
                            isUserBubble: true
                        )
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .fill(AgyTheme.userBubble(colorScheme))
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .strokeBorder(AgyTheme.userBubbleBorder(colorScheme), lineWidth: 0.6)
                )
                .fixedSize(horizontal: false, vertical: true)
                .contextMenu {
                    Button {
                        copyMessageText()
                    } label: {
                        Label(store.t(.copy), systemImage: "doc.on.doc")
                    }
                }

                if !displayTime.isEmpty {
                    Text(displayTime)
                        .font(.system(size: 10).monospacedDigit())
                        .foregroundStyle(AgyTheme.subtleText(colorScheme))
                        .padding(.trailing, 4)
                        .help(fullTimestamp ?? displayTime)
                }
            }
            .frame(maxWidth: 520, alignment: .trailing)
        }
    }

    // MARK: - Grok Clean-Canvas Bot Response (No Heavy Outer Card Box)

    private var botMessageRow: some View {
        let sender = store.entity(for: message.senderId) ?? threadEntity

        return HStack(alignment: .top, spacing: 11) {
            EntityAvatarView(
                entity: sender,
                allEntities: store.entities,
                client: store.currentAPIClient(),
                size: 28
            )
            .padding(.top, 2)

            VStack(alignment: .leading, spacing: 7) {
                HStack(spacing: 6) {
                    Text(sender.name)
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(.primary)
                    if !sender.role.isEmpty {
                        Text(sender.role)
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                    }
                    if !displayTime.isEmpty {
                        Text("· \(displayTime)")
                            .font(.system(size: 10.5).monospacedDigit())
                            .foregroundStyle(AgyTheme.subtleText(colorScheme))
                            .help(fullTimestamp ?? displayTime)
                    }
                    Spacer(minLength: 8)
                    if isHovering && !message.text.isEmpty {
                        Button {
                            copyMessageText()
                        } label: {
                            Image(systemName: "doc.on.doc")
                                .font(.system(size: 11))
                                .foregroundStyle(.secondary)
                        }
                        .buttonStyle(.plain)
                        .help(store.t(.copy))
                    }
                }

                if let reasoning = message.meta?.reasoning, reasoning.hasVisibleDetails {
                    reasoningDisclosure(reasoning)
                }

                if !message.attachments.isEmpty {
                    attachmentStrip(message.attachments)
                }

                if !message.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    MarkdownContentView(
                        text: message.text,
                        fontSize: store.fontSize,
                        isUserBubble: false
                    )
                }

                let inlineImages = MarkdownBlockCache.shared.localImagePaths(for: message.text)
                if !inlineImages.isEmpty {
                    inlineImageGrid(inlineImages)
                }

                if let createdId = message.meta?.createdBotId, let created = store.entity(for: createdId) {
                    createdBotCard(created)
                }
            }
            .frame(maxWidth: 760, alignment: .leading)
            .contextMenu {
                Button {
                    copyMessageText()
                } label: {
                    Label(store.t(.copy), systemImage: "doc.on.doc")
                }
            }

            Spacer(minLength: 32)
        }
        .padding(.vertical, 2)
        .onHover { hovering in
            isHovering = hovering
        }
    }

    // MARK: - Chief Delegation Trace Card

    private var routingTraceCard: some View {
        let steps = message.meta?.steps ?? []
        let finishedCount = steps.filter { $0.isDone || $0.isError }.count
        let hasError = steps.contains(where: \.isError)
        let running = !steps.isEmpty && finishedCount < steps.count
        let title = message.meta?.summaryTitle ?? (message.text.isEmpty ? "Chief Delegation" : message.text)

        return VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.easeInOut(duration: 0.16)) {
                    traceExpanded.toggle()
                }
            } label: {
                HStack(spacing: 8) {
                    Circle()
                        .fill(running ? AgyTheme.accent(colorScheme) : (hasError ? Color.orange : Color.green))
                        .frame(width: 7, height: 7)
                    Text(running ? "\(title) (\(finishedCount)/\(steps.count))" : title)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Spacer()
                    Image(systemName: traceExpanded ? "chevron.up" : "chevron.down")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if traceExpanded && !steps.isEmpty {
                Divider().overlay(AgyTheme.hairline(colorScheme))
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(steps.enumerated()), id: \.offset) { _, step in
                        HStack(spacing: 8) {
                            Image(
                                systemName: step.isError
                                    ? "xmark.circle.fill"
                                    : step.isDone ? "checkmark.circle.fill" : "clock.fill"
                            )
                            .font(.system(size: 11))
                            .foregroundStyle(step.isError ? .red : (step.isDone ? .green : AgyTheme.accent(colorScheme)))
                            Text(step.label ?? "")
                                .font(.system(size: 12))
                                .foregroundStyle(.secondary)
                            Spacer()
                        }
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
            }
        }
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(AgyTheme.elevatedSurface(colorScheme))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.75)
        )
        .frame(maxWidth: 680, alignment: .leading)
        .padding(.leading, 39)
        .padding(.vertical, 2)
    }

    private func reasoningDisclosure(_ reasoning: ReasoningMeta) -> some View {
        let tools = reasoning.allToolCalls
        let durationSec = reasoning.durationMs.map { String(format: "%.1fs", Double($0) / 1000.0) }

        return VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(.easeInOut(duration: 0.16)) {
                    reasoningExpanded.toggle()
                }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "sparkles")
                        .font(.system(size: 11))
                        .foregroundStyle(AgyTheme.accent(colorScheme))
                    Text(store.t(.thinkingTitle))
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundStyle(.primary)
                    if !tools.isEmpty {
                        Text(store.t(.stepsCount, vars: ["n": "\(tools.count)"]))
                            .font(.system(size: 10.5, design: .monospaced))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1.5)
                            .background(Capsule().fill(AgyTheme.accent(colorScheme).opacity(0.14)))
                            .foregroundStyle(AgyTheme.accent(colorScheme))
                    }
                    if let durationSec {
                        Text(durationSec)
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    Image(systemName: reasoningExpanded ? "chevron.up" : "chevron.down")
                        .font(.system(size: 10))
                        .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 7)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if reasoningExpanded {
                Divider().overlay(AgyTheme.hairline(colorScheme))
                VStack(alignment: .leading, spacing: 6) {
                    if let thought = reasoning.thinking, !thought.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Text(thought)
                            .font(.system(size: max(11.5, CGFloat(store.fontSize.bodySize) - 1.5)))
                            .foregroundStyle(.secondary)
                            .textSelection(.enabled)
                    }
                    if !tools.isEmpty {
                        FlowLayout(spacing: 5) {
                            ForEach(Array(tools.prefix(24).enumerated()), id: \.offset) { _, tool in
                                Text(tool.displayLabel)
                                    .font(.system(size: 10.5, design: .monospaced))
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 3)
                                    .background(
                                        RoundedRectangle(cornerRadius: 5, style: .continuous)
                                            .fill(AgyTheme.codeBackground(colorScheme))
                                    )
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 5, style: .continuous)
                                            .strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.6)
                                    )
                                    .foregroundStyle(tool.isError ? Color.red : AgyTheme.accent(colorScheme))
                                    .lineLimit(1)
                            }
                        }
                    }
                }
                .padding(.horizontal, 10)
                .padding(.bottom, 8)
            }
        }
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(AgyTheme.elevatedSurface(colorScheme).opacity(0.75))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.7)
        )
    }

    private func attachmentStrip(_ items: [AttachmentItem]) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(items) { att in
                if att.isImage && !att.path.isEmpty {
                    RemoteThumbnailView(absPath: att.path, name: att.name, client: store.currentAPIClient()) {
                        store.lightboxImagePath = att.path
                    }
                } else {
                    HStack(spacing: 6) {
                        Image(systemName: "doc.fill")
                            .font(.system(size: 12))
                            .foregroundStyle(AgyTheme.accent(colorScheme))
                        Text(att.name)
                            .font(.system(size: 12, weight: .medium))
                            .lineLimit(1)
                        Text(ByteCountFormatter.string(fromByteCount: Int64(att.size), countStyle: .file))
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 6)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(AgyTheme.elevatedSurface(colorScheme))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.6)
                    )
                }
            }
        }
    }

    private func inlineImageGrid(_ paths: [String]) -> some View {
        FlowLayout(spacing: 8) {
            ForEach(paths, id: \.self) { imgPath in
                RemoteThumbnailView(
                    absPath: imgPath,
                    name: URL(fileURLWithPath: imgPath).lastPathComponent,
                    client: store.currentAPIClient()
                ) {
                    store.lightboxImagePath = imgPath
                }
            }
        }
    }

    private func createdBotCard(_ bot: Entity) -> some View {
        Button {
            store.selectThread(bot.id)
        } label: {
            HStack(spacing: 10) {
                EntityAvatarView(entity: bot, allEntities: store.entities, client: store.currentAPIClient(), size: 32)
                VStack(alignment: .leading, spacing: 2) {
                    Text(bot.name)
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(.primary)
                    Text("\(bot.role) · \(AcpModelCatalog.displayLabel(for: bot.model))")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(.secondary)
            }
            .padding(9)
            .background(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(AgyTheme.elevatedSurface(colorScheme))
            )
            .overlay(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .strokeBorder(AgyTheme.accent(colorScheme).opacity(0.35), lineWidth: 0.8)
            )
        }
        .buttonStyle(.plain)
    }

    private func copyMessageText() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(message.text, forType: .string)
        store.showToast(store.t(.copied))
    }
}

struct RemoteThumbnailView: View {
    let absPath: String
    let name: String
    let client: AgyBotAPIClient?
    let onTap: () -> Void

    @State private var image: NSImage?
    @State private var failed = false

    var body: some View {
        let displayImage = image ?? AuthenticatedImageCache.shared.cachedMedia(absPath: absPath)
        Button(action: onTap) {
            ZStack {
                if let displayImage {
                    Image(nsImage: displayImage)
                        .resizable()
                        .scaledToFill()
                        .frame(maxWidth: 240, maxHeight: 168)
                        .clipped()
                } else if failed {
                    Label(name, systemImage: "photo")
                        .font(.system(size: 11.5))
                        .padding(10)
                } else {
                    ProgressView()
                        .controlSize(.small)
                        .frame(width: 140, height: 96)
                }
            }
            .background(Color.black.opacity(0.08))
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.plain)
        .task(id: absPath) {
            if let hit = AuthenticatedImageCache.shared.cachedMedia(absPath: absPath) {
                if image !== hit { image = hit }
                failed = false
                return
            }
            let loaded = await AuthenticatedImageCache.shared.loadMedia(absPath: absPath, client: client)
            image = loaded
            failed = loaded == nil
        }
    }
}

/// Bounded wrapping layout for tool chips and inline image cards (never returns infinite width).
struct FlowLayout: Layout {
    var spacing: CGFloat = 6
    var fallbackWidth: CGFloat = 220

    private func resolvedMaxWidth(_ proposal: ProposedViewSize) -> CGFloat {
        if let w = proposal.width, w.isFinite, w > 1 {
            return w
        }
        return fallbackWidth
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = resolvedMaxWidth(proposal)
        let childProposal = ProposedViewSize(width: maxWidth, height: nil)
        var x: CGFloat = 0
        var y: CGFloat = 0
        var rowHeight: CGFloat = 0
        var maxRowWidth: CGFloat = 0
        for subview in subviews {
            let rawSize = subview.sizeThatFits(childProposal)
            let w = min(maxWidth, rawSize.width)
            let h = rawSize.height
            if x + w > maxWidth && x > 0 {
                maxRowWidth = max(maxRowWidth, x - spacing)
                x = 0
                y += rowHeight + spacing
                rowHeight = 0
            }
            x += w + spacing
            rowHeight = max(rowHeight, h)
        }
        if x > 0 {
            maxRowWidth = max(maxRowWidth, x - spacing)
        }
        return CGSize(width: min(maxWidth, maxRowWidth), height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let maxWidth = bounds.width.isFinite && bounds.width > 1 ? bounds.width : fallbackWidth
        let childProposal = ProposedViewSize(width: maxWidth, height: nil)
        var x = bounds.minX
        var y = bounds.minY
        var rowHeight: CGFloat = 0
        for subview in subviews {
            let rawSize = subview.sizeThatFits(childProposal)
            let w = min(maxWidth, rawSize.width)
            let h = rawSize.height
            if x + w > bounds.maxX + 0.5 && x > bounds.minX {
                x = bounds.minX
                y += rowHeight + spacing
                rowHeight = 0
            }
            subview.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: w, height: h))
            x += w + spacing
            rowHeight = max(rowHeight, h)
        }
    }
}
