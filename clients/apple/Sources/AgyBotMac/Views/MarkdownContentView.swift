import SwiftUI
import AppKit
import AgyBotCore

struct MarkdownContentView: View {
    let text: String
    var fontSize: FontSizeLevel = .standard
    var isUserBubble: Bool = false

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let (fingerprint, segments) = RichTextRenderCache.shared.segments(for: text)
        VStack(alignment: .leading, spacing: isUserBubble ? 5 : 10) {
            ForEach(segments) { segment in
                switch segment.kind {
                case .prose(let proseBlocks):
                    SelectableRichTextView(
                        blocks: proseBlocks,
                        renderKey: RichTextRenderKey(
                            textFingerprint: fingerprint,
                            segmentId: segment.id,
                            fontSize: fontSize,
                            isDark: colorScheme == .dark,
                            isUserBubble: isUserBubble,
                            isQuote: false
                        ),
                        fontSize: fontSize,
                        colorScheme: colorScheme,
                        isUserBubble: isUserBubble,
                        isQuote: false,
                        hugContentWidth: isUserBubble
                    )

                case .blockQuote(let nested):
                    BlockQuoteCardView(
                        blocks: nested,
                        textFingerprint: fingerprint,
                        segmentId: segment.id,
                        fontSize: fontSize,
                        isUserBubble: isUserBubble
                    )

                case .codeBlock(let language, let code, let tokens):
                    CodeBlockCardView(
                        language: language,
                        code: code,
                        tokens: tokens,
                        codeFontSize: CGFloat(fontSize.codeSize)
                    )

                case .table(let headers, let alignments, let rows):
                    MarkdownTableView(
                        headers: headers,
                        alignments: alignments,
                        rows: rows,
                        fontSize: CGFloat(fontSize.bodySize) - 1
                    )

                case .thematicBreak:
                    Rectangle()
                        .fill(AgyTheme.hairline(colorScheme))
                        .frame(height: 1)
                        .padding(.vertical, 4)
                }
            }
        }
    }
}

// MARK: - Block Grouping (Merge consecutive prose blocks for continuous drag selection)

private struct TextFingerprint: Hashable {
    let utf8Count: Int
    let hashKey: Int
    let prefix: String
    let suffix: String

    init(_ text: String) {
        self.utf8Count = text.utf8.count
        self.hashKey = text.hashValue
        self.prefix = String(text.prefix(32))
        self.suffix = String(text.suffix(32))
    }
}

private struct MarkdownSegment: Identifiable {
    enum Kind {
        case prose([MarkdownBlock])
        case blockQuote([MarkdownBlock])
        case codeBlock(language: String?, code: String, tokens: [SyntaxToken])
        case table(headers: [AttributedString], alignments: [MarkdownTableAlignment], rows: [[AttributedString]])
        case thematicBreak
    }

    let id: String
    let kind: Kind

    static func group(_ blocks: [MarkdownBlock]) -> [MarkdownSegment] {
        var result: [MarkdownSegment] = []
        var pendingProse: [MarkdownBlock] = []

        func flushProse() {
            guard !pendingProse.isEmpty else { return }
            let firstId = pendingProse[0].id
            result.append(MarkdownSegment(id: "prose_\(firstId)", kind: .prose(pendingProse)))
            pendingProse.removeAll(keepingCapacity: true)
        }

        for block in blocks {
            switch block.kind {
            case .heading, .paragraph, .unorderedList, .orderedList:
                pendingProse.append(block)
            case .blockQuote(let nested):
                flushProse()
                result.append(MarkdownSegment(id: block.id, kind: .blockQuote(nested)))
            case .codeBlock(let lang, let code, let tokens):
                flushProse()
                result.append(MarkdownSegment(id: block.id, kind: .codeBlock(language: lang, code: code, tokens: tokens)))
            case .table(let headers, let alignments, let rows):
                flushProse()
                result.append(MarkdownSegment(id: block.id, kind: .table(headers: headers, alignments: alignments, rows: rows)))
            case .thematicBreak:
                flushProse()
                result.append(MarkdownSegment(id: block.id, kind: .thematicBreak))
            }
        }
        flushProse()
        return result
    }
}

// MARK: - BlockQuote Card (Full Multi-Paragraph Selection + One-Click Copy)

private struct BlockQuoteCardView: View {
    let blocks: [MarkdownBlock]
    let textFingerprint: TextFingerprint
    let segmentId: String
    let fontSize: FontSizeLevel
    let isUserBubble: Bool

    @Environment(\.colorScheme) private var colorScheme
    @State private var copied = false
    @State private var isHovering = false

    var body: some View {
        let hasRichNestedBlocks = blocks.contains { block in
            switch block.kind {
            case .table, .codeBlock, .thematicBreak:
                return true
            default:
                return false
            }
        }

        ZStack(alignment: .topTrailing) {
            if hasRichNestedBlocks {
                let segments = MarkdownSegment.group(blocks)
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(segments) { seg in
                        switch seg.kind {
                        case .prose(let proseBlocks):
                            SelectableRichTextView(
                                blocks: proseBlocks,
                                renderKey: RichTextRenderKey(
                                    textFingerprint: textFingerprint,
                                    segmentId: "\(segmentId)_\(seg.id)",
                                    fontSize: fontSize,
                                    isDark: colorScheme == .dark,
                                    isUserBubble: isUserBubble,
                                    isQuote: true
                                ),
                                fontSize: fontSize,
                                colorScheme: colorScheme,
                                isUserBubble: isUserBubble,
                                isQuote: true,
                                hugContentWidth: false
                            )
                        case .blockQuote(let nested):
                            BlockQuoteCardView(
                                blocks: nested,
                                textFingerprint: textFingerprint,
                                segmentId: "\(segmentId)_\(seg.id)",
                                fontSize: fontSize,
                                isUserBubble: isUserBubble
                            )
                        case .codeBlock(let language, let code, let tokens):
                            CodeBlockCardView(
                                language: language,
                                code: code,
                                tokens: tokens,
                                codeFontSize: CGFloat(fontSize.codeSize)
                            )
                        case .table(let headers, let alignments, let rows):
                            MarkdownTableView(
                                headers: headers,
                                alignments: alignments,
                                rows: rows,
                                fontSize: CGFloat(fontSize.bodySize) - 1
                            )
                        case .thematicBreak:
                            Rectangle()
                                .fill(AgyTheme.hairline(colorScheme))
                                .frame(height: 1)
                                .padding(.vertical, 2)
                        }
                    }
                }
                .padding(.leading, 14)
                .padding(.trailing, 36)
                .padding(.vertical, 9)
            } else {
                SelectableRichTextView(
                    blocks: blocks,
                    renderKey: RichTextRenderKey(
                        textFingerprint: textFingerprint,
                        segmentId: segmentId,
                        fontSize: fontSize,
                        isDark: colorScheme == .dark,
                        isUserBubble: isUserBubble,
                        isQuote: true
                    ),
                    fontSize: fontSize,
                    colorScheme: colorScheme,
                    isUserBubble: isUserBubble,
                    isQuote: true,
                    hugContentWidth: false
                )
                .padding(.leading, 14)
                .padding(.trailing, 36)
                .padding(.vertical, 9)
            }

            Button {
                let text = MarkdownNSAttributedBuilder.plainText(for: blocks)
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(text, forType: .string)
                copied = true
                Task {
                    try? await Task.sleep(nanoseconds: 1_500_000_000)
                    copied = false
                }
            } label: {
                HStack(spacing: 3) {
                    Image(systemName: copied ? "checkmark" : "doc.on.doc")
                        .font(.system(size: 10.5, weight: .medium))
                    if copied {
                        Text("Copied")
                            .font(.system(size: 10.5, weight: .medium))
                    }
                }
                .foregroundStyle(copied ? Color.green : .secondary)
                .padding(.horizontal, 6)
                .padding(.vertical, 4)
                .background(
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(AgyTheme.canvasBackground(colorScheme).opacity(isHovering || copied ? 0.85 : 0.45))
                )
            }
            .buttonStyle(.plain)
            .opacity(isHovering || copied ? 1.0 : 0.55)
            .padding(.top, 6)
            .padding(.trailing, 6)
            .help("Copy quote")
        }
        .background(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .fill(AgyTheme.elevatedSurface(colorScheme).opacity(0.75))
        )
        .overlay(alignment: .leading) {
            RoundedRectangle(cornerRadius: 2, style: .continuous)
                .fill(AgyTheme.accent(colorScheme))
                .frame(width: 3)
                .padding(.vertical, 6)
                .padding(.leading, 4)
        }
        .onHover { hovering in
            isHovering = hovering
        }
    }
}

// MARK: - Global MainActor Rich-Text Layout & Segment Cache (0ms Thread Switch)

private struct RichTextRenderKey: Hashable {
    let textFingerprint: TextFingerprint
    let segmentId: String
    let fontSize: FontSizeLevel
    let isDark: Bool
    let isUserBubble: Bool
    let isQuote: Bool
}

@MainActor
private final class RichTextRenderCache {
    static let shared = RichTextRenderCache()

    private struct SizeCacheKey: Hashable {
        let renderKey: RichTextRenderKey
        let widthBucket: Int
    }

    private var segmentCache: [TextFingerprint: [MarkdownSegment]] = [:]
    private var segmentOrder: [TextFingerprint] = []

    private var attributedCache: [RichTextRenderKey: NSAttributedString] = [:]
    private var attributedOrder: [RichTextRenderKey] = []

    private var sizeCache: [SizeCacheKey: CGSize] = [:]

    // Single reusable offscreen TextKit 1 scratch engine — zero allocations per width probe
    private let scratchStorage = NSTextStorage()
    private let scratchLayoutManager = NSLayoutManager()
    private let scratchContainer = NSTextContainer(size: NSSize(width: 492, height: CGFloat.greatestFiniteMagnitude))

    private init() {
        scratchContainer.lineFragmentPadding = 0
        scratchContainer.widthTracksTextView = false
        scratchLayoutManager.addTextContainer(scratchContainer)
        scratchStorage.addLayoutManager(scratchLayoutManager)
    }

    func segments(for markdown: String) -> (TextFingerprint, [MarkdownSegment]) {
        let fp = TextFingerprint(markdown)
        if let hit = segmentCache[fp] {
            return (fp, hit)
        }
        let blocks = MarkdownBlockCache.shared.blocks(for: markdown)
        let grouped = MarkdownSegment.group(blocks)
        segmentOrder.append(fp)
        if segmentOrder.count > 400, let oldest = segmentOrder.first {
            segmentOrder.removeFirst()
            segmentCache.removeValue(forKey: oldest)
        }
        segmentCache[fp] = grouped
        return (fp, grouped)
    }

    func attributedString(
        for key: RichTextRenderKey,
        blocks: [MarkdownBlock],
        colorScheme: ColorScheme
    ) -> NSAttributedString {
        if let hit = attributedCache[key] {
            return hit
        }
        let built = MarkdownNSAttributedBuilder.build(
            blocks: blocks,
            fontSize: key.fontSize,
            colorScheme: colorScheme,
            isUserBubble: key.isUserBubble,
            isQuote: key.isQuote
        )
        attributedOrder.append(key)
        if attributedOrder.count > 512, let oldest = attributedOrder.first {
            attributedOrder.removeFirst()
            attributedCache.removeValue(forKey: oldest)
        }
        attributedCache[key] = built
        return built
    }

    func measure(key: RichTextRenderKey, attributed: NSAttributedString, maxWidth: CGFloat) -> CGSize {
        guard attributed.length > 0 else { return .zero }
        let clampedW = max(1, maxWidth)
        let bucket = Int((clampedW * 2).rounded())
        let sizeKey = SizeCacheKey(renderKey: key, widthBucket: bucket)
        if let hit = sizeCache[sizeKey] {
            return hit
        }

        scratchContainer.containerSize = NSSize(width: clampedW, height: .greatestFiniteMagnitude)
        scratchStorage.setAttributedString(attributed)
        scratchLayoutManager.ensureLayout(for: scratchContainer)

        let glyphRange = scratchLayoutManager.glyphRange(for: scratchContainer)
        var maxLineW: CGFloat = 0
        if glyphRange.length > 0 {
            scratchLayoutManager.enumerateLineFragments(forGlyphRange: glyphRange) { _, usedRect, _, _, _ in
                if usedRect.width > maxLineW {
                    maxLineW = usedRect.width
                }
            }
        }
        let used = scratchLayoutManager.usedRect(for: scratchContainer)
        let size = CGSize(width: maxLineW > 0 ? maxLineW : used.width, height: used.height)

        if sizeCache.count > 2400 {
            sizeCache.removeAll(keepingCapacity: true)
        }
        sizeCache[sizeKey] = size
        return size
    }
}

// MARK: - Native AppKit Multi-Paragraph Selectable Rich Text View

private struct SelectableRichTextView: NSViewRepresentable {
    let blocks: [MarkdownBlock]
    let renderKey: RichTextRenderKey
    let fontSize: FontSizeLevel
    let colorScheme: ColorScheme
    let isUserBubble: Bool
    let isQuote: Bool
    let hugContentWidth: Bool

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeNSView(context: Context) -> NonScrollingRichTextView {
        let tv = NonScrollingRichTextView.makeTextKit1()
        tv.isEditable = false
        tv.isSelectable = true
        tv.isRichText = true
        tv.drawsBackground = false
        tv.backgroundColor = .clear
        tv.wantsLayer = true
        tv.clipsToBounds = true
        tv.textContainerInset = .zero
        tv.textContainer?.lineFragmentPadding = 0
        tv.textContainer?.widthTracksTextView = false
        tv.isVerticallyResizable = false
        tv.isHorizontallyResizable = false
        tv.allowsUndo = false
        tv.isAutomaticLinkDetectionEnabled = false
        tv.isAutomaticDataDetectionEnabled = false
        applyContent(to: tv, coordinator: context.coordinator)
        return tv
    }

    func updateNSView(_ nsView: NonScrollingRichTextView, context: Context) {
        applyContent(to: nsView, coordinator: context.coordinator)
    }

    func sizeThatFits(
        _ proposal: ProposedViewSize,
        nsView: NonScrollingRichTextView,
        context: Context
    ) -> CGSize? {
        applyContent(to: nsView, coordinator: context.coordinator)
        guard let attributed = context.coordinator.attributedString else {
            return nil
        }

        let minHeight = ceil(CGFloat(fontSize.bodySize) * 1.35)
        let naturalCap: CGFloat = isUserBubble ? 492 : 760

        let proposedW = proposal.width
        let measureW: CGFloat
        if let w = proposedW {
            if !w.isFinite {
                // .infinity probe: report natural tight width up to cap
                measureW = naturalCap
            } else if w <= 1 {
                // 0 / minimum probe: allow SwiftUI HStack/VStack to shrink cleanly instead of locking to 680pt
                let tiny = RichTextRenderCache.shared.measure(key: renderKey, attributed: attributed, maxWidth: 64)
                return CGSize(width: max(1, min(64, ceil(tiny.width) + 2)), height: max(minHeight, ceil(tiny.height) + 2))
            } else {
                measureW = w
            }
        } else {
            // nil / ideal probe
            measureW = naturalCap
        }

        let measured = RichTextRenderCache.shared.measure(key: renderKey, attributed: attributed, maxWidth: measureW)
        let tightW = min(measureW, ceil(measured.width) + 2)
        let finalW: CGFloat
        if hugContentWidth || proposedW == nil || proposedW == .infinity {
            finalW = max(1, tightW)
        } else {
            finalW = max(1, measureW)
        }
        let finalH = max(minHeight, ceil(measured.height) + 2)
        return CGSize(width: finalW, height: finalH)
    }

    private func applyContent(to tv: NonScrollingRichTextView, coordinator: Coordinator) {
        guard coordinator.lastRenderKey != renderKey else { return }
        coordinator.lastRenderKey = renderKey

        let attributed = RichTextRenderCache.shared.attributedString(
            for: renderKey,
            blocks: blocks,
            colorScheme: colorScheme
        )
        coordinator.attributedString = attributed
        tv.textStorage?.setAttributedString(attributed)
        let accent = MarkdownNSAttributedBuilder.accentNSColor(colorScheme)
        tv.linkTextAttributes = [
            .foregroundColor: accent,
            .underlineStyle: NSUnderlineStyle.single.rawValue,
            .cursor: NSCursor.pointingHand,
        ]
        tv.syncContainerWidthToBounds()
        tv.invalidateIntrinsicContentSize()
    }

    final class Coordinator {
        var lastRenderKey: RichTextRenderKey?
        var attributedString: NSAttributedString?
    }
}

/// Read-only TextKit 1 NSTextView that supports full multi-paragraph mouse drag selection & link clicks
/// without intercepting scroll wheel events or allowing text to overflow its SwiftUI frame bounds.
final class NonScrollingRichTextView: NSTextView {
    static func makeTextKit1() -> NonScrollingRichTextView {
        let storage = NSTextStorage()
        let lm = NSLayoutManager()
        let tc = NSTextContainer(size: NSSize(width: 492, height: CGFloat.greatestFiniteMagnitude))
        tc.lineFragmentPadding = 0
        tc.widthTracksTextView = false
        lm.addTextContainer(tc)
        storage.addLayoutManager(lm)
        return NonScrollingRichTextView(frame: .zero, textContainer: tc)
    }

    func syncContainerWidthToBounds() {
        guard let tc = textContainer, bounds.width > 1 else { return }
        if abs(tc.containerSize.width - bounds.width) > 0.5 {
            tc.containerSize = NSSize(width: bounds.width, height: .greatestFiniteMagnitude)
            layoutManager?.ensureLayout(for: tc)
        }
    }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        syncContainerWidthToBounds()
    }

    override func layout() {
        syncContainerWidthToBounds()
        super.layout()
    }

    override func scrollWheel(with event: NSEvent) {
        nextResponder?.scrollWheel(with: event)
    }
}

// MARK: - NSAttributedString Builder for Markdown AST

private enum MarkdownNSAttributedBuilder {
    static func accentNSColor(_ scheme: ColorScheme) -> NSColor {
        scheme == .dark
            ? NSColor(srgbRed: 0x38 / 255.0, green: 0xBD / 255.0, blue: 0xF8 / 255.0, alpha: 1)
            : NSColor(srgbRed: 0x25 / 255.0, green: 0x63 / 255.0, blue: 0xEB / 255.0, alpha: 1)
    }

    private static func primaryNSColor(_ scheme: ColorScheme, isUserBubble: Bool, isQuote: Bool) -> NSColor {
        let base: NSColor
        if isUserBubble {
            base = scheme == .dark
                ? NSColor(srgbRed: 0xF1 / 255.0, green: 0xF5 / 255.0, blue: 0xF9 / 255.0, alpha: 1)
                : NSColor(srgbRed: 0x0F / 255.0, green: 0x17 / 255.0, blue: 0x2A / 255.0, alpha: 1)
        } else {
            base = scheme == .dark
                ? NSColor(srgbRed: 0xEC / 255.0, green: 0xF1 / 255.0, blue: 0xF8 / 255.0, alpha: 1)
                : NSColor(srgbRed: 0x11 / 255.0, green: 0x18 / 255.0, blue: 0x27 / 255.0, alpha: 1)
        }
        return isQuote ? base.withAlphaComponent(0.9) : base
    }

    private static func secondaryNSColor(_ scheme: ColorScheme) -> NSColor {
        scheme == .dark
            ? NSColor(white: 1.0, alpha: 0.56)
            : NSColor(white: 0.0, alpha: 0.52)
    }

    private static func inlineCodeBgNSColor(_ scheme: ColorScheme) -> NSColor {
        scheme == .dark
            ? NSColor(white: 1.0, alpha: 0.09)
            : NSColor(white: 0.0, alpha: 0.055)
    }

    static func plainText(for blocks: [MarkdownBlock]) -> String {
        var parts: [String] = []
        for block in blocks {
            switch block.kind {
            case .heading(_, let attr), .paragraph(let attr):
                parts.append(String(attr.characters))
            case .codeBlock(_, let code, _):
                parts.append(code)
            case .blockQuote(let nested):
                parts.append(plainText(for: nested))
            case .unorderedList(let items):
                let lines = items.map { formatPlainListItem($0, marker: "• ", indent: "") }
                parts.append(lines.joined(separator: "\n"))
            case .orderedList(let start, let items):
                let lines = items.enumerated().map { idx, item in
                    formatPlainListItem(item, marker: "\(start + idx). ", indent: "")
                }
                parts.append(lines.joined(separator: "\n"))
            case .table(let headers, _, let rows):
                let headerLine = headers.map { String($0.characters) }.joined(separator: " | ")
                let rowLines = rows.map { row in row.map { String($0.characters) }.joined(separator: " | ") }
                parts.append(([headerLine] + rowLines).joined(separator: "\n"))
            case .thematicBreak:
                parts.append("---")
            }
        }
        return parts.joined(separator: "\n\n")
    }

    private static func formatPlainListItem(_ item: MarkdownListItem, marker: String, indent: String) -> String {
        let prefix: String
        if let checked = item.checkbox {
            prefix = checked ? "[x] " : "[ ] "
        } else {
            prefix = marker
        }
        var line = "\(indent)\(prefix)\(String(item.text.characters))"
        if !item.children.isEmpty {
            let sub = plainText(for: item.children)
                .split(separator: "\n", omittingEmptySubsequences: false)
                .map { "\(indent)  \($0)" }
                .joined(separator: "\n")
            line += "\n\(sub)"
        }
        return line
    }

    static func build(
        blocks: [MarkdownBlock],
        fontSize: FontSizeLevel,
        colorScheme: ColorScheme,
        isUserBubble: Bool,
        isQuote: Bool
    ) -> NSAttributedString {
        let out = NSMutableAttributedString()
        let bodyPt = CGFloat(fontSize.bodySize)
        let codePt = CGFloat(fontSize.codeSize)
        let scale = CGFloat(fontSize.scaleFactor)
        let primary = primaryNSColor(colorScheme, isUserBubble: isUserBubble, isQuote: isQuote)
        let secondary = secondaryNSColor(colorScheme)
        let accent = accentNSColor(colorScheme)
        let codeBg = inlineCodeBgNSColor(colorScheme)

        func appendParagraphGap(_ heightPt: CGFloat = 6.0) {
            guard out.length > 0 else { return }
            let gapStyle = NSMutableParagraphStyle()
            gapStyle.lineSpacing = 0
            gapStyle.paragraphSpacing = 0
            gapStyle.paragraphSpacingBefore = 0
            gapStyle.maximumLineHeight = heightPt
            gapStyle.minimumLineHeight = heightPt
            // Double newline ensures Cmd+C pastes real blank lines between paragraphs (ideal for X quotes)
            out.append(NSAttributedString(string: "\n", attributes: [.font: NSFont.systemFont(ofSize: bodyPt)]))
            out.append(NSAttributedString(
                string: "\n",
                attributes: [
                    .font: NSFont.systemFont(ofSize: heightPt),
                    .paragraphStyle: gapStyle,
                ]
            ))
        }

        func appendSingleNewline() {
            guard out.length > 0 else { return }
            out.append(NSAttributedString(string: "\n", attributes: [.font: NSFont.systemFont(ofSize: bodyPt)]))
        }

        func appendBlocks(_ items: [MarkdownBlock], indentLevel: Int) {
            for (idx, block) in items.enumerated() {
                if idx > 0 {
                    appendParagraphGap(isUserBubble ? 4.5 : 7.0)
                }
                switch block.kind {
                case .heading(let level, let attr):
                    let hSize: CGFloat
                    let hWeight: NSFont.Weight
                    switch level {
                    case 1: hSize = 17.5 * scale; hWeight = .bold
                    case 2: hSize = 15.5 * scale; hWeight = .bold
                    case 3: hSize = 14.5 * scale; hWeight = .semibold
                    default: hSize = 13.5 * scale; hWeight = .semibold
                    }
                    let style = NSMutableParagraphStyle()
                    style.lineSpacing = hSize * 0.2
                    style.paragraphSpacingBefore = idx == 0 ? 0 : (level <= 2 ? 4 : 2)
                    style.paragraphSpacing = 2
                    let rendered = convertInline(
                        attr,
                        baseFont: NSFont.systemFont(ofSize: hSize, weight: hWeight),
                        codeFont: NSFont.monospacedSystemFont(ofSize: max(codePt, hSize - 1.5), weight: .semibold),
                        primaryColor: primary,
                        accentColor: accent,
                        codeBg: codeBg,
                        paragraphStyle: style
                    )
                    out.append(rendered)

                case .paragraph(let attr):
                    let style = NSMutableParagraphStyle()
                    style.lineSpacing = bodyPt * 0.28
                    if indentLevel > 0 {
                        let indent = CGFloat(indentLevel) * 18
                        style.firstLineHeadIndent = indent
                        style.headIndent = indent
                    }
                    let rendered = convertInline(
                        attr,
                        baseFont: NSFont.systemFont(ofSize: bodyPt),
                        codeFont: NSFont.monospacedSystemFont(ofSize: codePt, weight: .regular),
                        primaryColor: primary,
                        accentColor: accent,
                        codeBg: codeBg,
                        paragraphStyle: style
                    )
                    out.append(rendered)

                case .unorderedList(let listItems):
                    appendListItems(
                        listItems,
                        orderedStart: nil,
                        indentLevel: indentLevel
                    )

                case .orderedList(let startIndex, let listItems):
                    appendListItems(
                        listItems,
                        orderedStart: startIndex,
                        indentLevel: indentLevel
                    )

                case .blockQuote(let nested):
                    appendBlocks(nested, indentLevel: indentLevel + 1)

                case .codeBlock(_, let code, _):
                    let style = NSMutableParagraphStyle()
                    style.lineSpacing = 3
                    out.append(NSAttributedString(
                        string: code,
                        attributes: [
                            .font: NSFont.monospacedSystemFont(ofSize: codePt, weight: .regular),
                            .foregroundColor: primary,
                            .backgroundColor: codeBg,
                            .paragraphStyle: style,
                        ]
                    ))

                case .table(let headers, _, let rows):
                    let headerLine = headers.map { String($0.characters).replacingOccurrences(of: "\n", with: " ") }.joined(separator: " | ")
                    let rowLines = rows.map { row in
                        row.map { String($0.characters).replacingOccurrences(of: "\n", with: " ") }.joined(separator: " | ")
                    }
                    let tableText = ([headerLine] + rowLines).filter { !$0.isEmpty }.joined(separator: "\n")
                    if !tableText.isEmpty {
                        let style = NSMutableParagraphStyle()
                        style.lineSpacing = 3
                        if indentLevel > 0 {
                            let indent = CGFloat(indentLevel) * 18
                            style.firstLineHeadIndent = indent
                            style.headIndent = indent
                        }
                        out.append(NSAttributedString(
                            string: tableText,
                            attributes: [
                                .font: NSFont.monospacedSystemFont(ofSize: max(10.5, codePt - 0.5), weight: .regular),
                                .foregroundColor: primary,
                                .paragraphStyle: style,
                            ]
                        ))
                    }

                case .thematicBreak:
                    break
                }
            }
        }

        func appendListItems(_ items: [MarkdownListItem], orderedStart: Int?, indentLevel: Int) {
            let baseIndent = CGFloat(indentLevel) * 18
            let hangWidth: CGFloat = orderedStart != nil ? 22 : 16

            for (idx, item) in items.enumerated() {
                if idx > 0 {
                    appendSingleNewline()
                }
                let style = NSMutableParagraphStyle()
                style.lineSpacing = bodyPt * 0.25
                style.paragraphSpacing = 3
                style.firstLineHeadIndent = baseIndent
                style.headIndent = baseIndent + hangWidth
                style.tabStops = [NSTextTab(textAlignment: .left, location: baseIndent + hangWidth)]

                let markerText: String
                let markerColor: NSColor
                if let checked = item.checkbox {
                    markerText = checked ? "☑\t" : "☐\t"
                    markerColor = checked ? accent : secondary
                } else if let start = orderedStart {
                    markerText = "\(start + idx).\t"
                    markerColor = secondary
                } else {
                    markerText = "•\t"
                    markerColor = secondary
                }

                let markerFont = orderedStart != nil
                    ? NSFont.monospacedDigitSystemFont(ofSize: bodyPt - 0.5, weight: .medium)
                    : NSFont.systemFont(ofSize: bodyPt, weight: .semibold)
                out.append(NSAttributedString(
                    string: markerText,
                    attributes: [
                        .font: markerFont,
                        .foregroundColor: markerColor,
                        .paragraphStyle: style,
                    ]
                ))

                if !item.text.characters.isEmpty {
                    let rendered = convertInline(
                        item.text,
                        baseFont: NSFont.systemFont(ofSize: bodyPt),
                        codeFont: NSFont.monospacedSystemFont(ofSize: codePt, weight: .regular),
                        primaryColor: primary,
                        accentColor: accent,
                        codeBg: codeBg,
                        paragraphStyle: style
                    )
                    out.append(rendered)
                }

                if !item.children.isEmpty {
                    appendSingleNewline()
                    appendBlocks(item.children, indentLevel: indentLevel + 1)
                }
            }
        }

        appendBlocks(blocks, indentLevel: 0)
        return out
    }

    private static func convertInline(
        _ attr: AttributedString,
        baseFont: NSFont,
        codeFont: NSFont,
        primaryColor: NSColor,
        accentColor: NSColor,
        codeBg: NSColor,
        paragraphStyle: NSParagraphStyle
    ) -> NSAttributedString {
        let out = NSMutableAttributedString()
        let fm = NSFontManager.shared

        for run in attr.runs {
            let chunk = String(attr[run.range].characters)
            guard !chunk.isEmpty else { continue }

            let intent = run.inlinePresentationIntent ?? []
            let isCode = intent.contains(.code)
            var font = isCode ? codeFont : baseFont

            if intent.contains(.stronglyEmphasized) {
                font = fm.convert(font, toHaveTrait: .boldFontMask)
            }
            if intent.contains(.emphasized) {
                font = fm.convert(font, toHaveTrait: .italicFontMask)
            }

            var attrs: [NSAttributedString.Key: Any] = [
                .font: font,
                .foregroundColor: primaryColor,
                .paragraphStyle: paragraphStyle,
            ]

            if isCode {
                attrs[.backgroundColor] = codeBg
            }
            if intent.contains(.strikethrough) {
                attrs[.strikethroughStyle] = NSUnderlineStyle.single.rawValue
            }
            if let link = run.link {
                attrs[.link] = link
                attrs[.foregroundColor] = accentColor
                attrs[.underlineStyle] = NSUnderlineStyle.single.rawValue
            }

            out.append(NSAttributedString(string: chunk, attributes: attrs))
        }
        return out
    }
}

// MARK: - Code Block & GFM Table Cards

private struct CodeBlockCardView: View {
    let language: String?
    let code: String
    let tokens: [SyntaxToken]
    let codeFontSize: CGFloat

    @Environment(\.colorScheme) private var colorScheme
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text((language?.isEmpty == false ? language! : "code").lowercased())
                    .font(.system(size: 11, weight: .medium, design: .monospaced))
                    .foregroundStyle(.secondary)
                Spacer()
                Button {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(code, forType: .string)
                    copied = true
                    Task {
                        try? await Task.sleep(nanoseconds: 1_500_000_000)
                        copied = false
                    }
                } label: {
                    Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(copied ? Color.green : .secondary)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(AgyTheme.codeHeader(colorScheme))

            Rectangle()
                .fill(AgyTheme.hairline(colorScheme))
                .frame(height: 0.5)

            ScrollView(.horizontal, showsIndicators: true) {
                Text(highlightedAttributedString)
                    .font(.system(size: codeFontSize, design: .monospaced))
                    .lineSpacing(3)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(AgyTheme.codeBackground(colorScheme))
        }
        .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 9, style: .continuous)
                .strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.75)
        )
    }

    private var highlightedAttributedString: AttributedString {
        var result = AttributedString()
        for token in tokens {
            var part = AttributedString(token.text)
            part.foregroundColor = AgyTheme.syntaxColor(for: token.kind, scheme: colorScheme)
            result.append(part)
        }
        return result
    }
}

private struct MarkdownTableView: View {
    let headers: [AttributedString]
    let alignments: [MarkdownTableAlignment]
    let rows: [[AttributedString]]
    let fontSize: CGFloat

    @Environment(\.colorScheme) private var colorScheme

    private let cellPadH: CGFloat = 10
    private let headerPadV: CGFloat = 7
    private let bodyPadV: CGFloat = 6

    var body: some View {
        let colWidths = computeColumnWidths()
        if colWidths.isEmpty {
            EmptyView()
        } else {
            let content = tableContent(colWidths: colWidths)
            ViewThatFits(in: .horizontal) {
                content
                ScrollView(.horizontal, showsIndicators: true) {
                    content
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            .contextMenu {
                Button {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(markdownTableText, forType: .string)
                } label: {
                    Label("Copy Table", systemImage: "doc.on.doc")
                }
            }
        }
    }

    private func tableContent(colWidths: [CGFloat]) -> some View {
        let colCount = colWidths.count
        let totalWidth = colWidths.reduce(0, +)

        return VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 0) {
                ForEach(0..<colCount, id: \.self) { col in
                    tableCell(
                        col < headers.count ? headers[col] : AttributedString(),
                        col: col,
                        width: colWidths[col],
                        isHeader: true
                    )
                }
            }
            .background(AgyTheme.codeHeader(colorScheme))

            ForEach(Array(rows.enumerated()), id: \.offset) { rowIdx, row in
                Rectangle()
                    .fill(AgyTheme.hairline(colorScheme))
                    .frame(height: 0.75)

                HStack(alignment: .top, spacing: 0) {
                    ForEach(0..<colCount, id: \.self) { col in
                        tableCell(
                            col < row.count ? row[col] : AttributedString(),
                            col: col,
                            width: colWidths[col],
                            isHeader: false
                        )
                    }
                }
                .background(rowIdx % 2 == 1 ? AgyTheme.elevatedSurface(colorScheme).opacity(0.45) : Color.clear)
            }
        }
        .frame(width: totalWidth, alignment: .leading)
        .overlay(alignment: .topLeading) {
            GeometryReader { geo in
                ForEach(1..<colWidths.count, id: \.self) { idx in
                    let x = colWidths.prefix(idx).reduce(0, +)
                    Rectangle()
                        .fill(AgyTheme.hairline(colorScheme).opacity(0.45))
                        .frame(width: 0.5, height: geo.size.height)
                        .offset(x: x)
                }
            }
            .allowsHitTesting(false)
        }
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .strokeBorder(AgyTheme.hairline(colorScheme), lineWidth: 0.75)
        )
    }

    private func tableCell(
        _ content: AttributedString,
        col: Int,
        width: CGFloat,
        isHeader: Bool
    ) -> some View {
        let innerWidth = max(16, width - cellPadH * 2)
        let displayAttr = content.characters.isEmpty ? AttributedString(" ") : content
        return Text(displayAttr)
            .font(.system(size: fontSize, weight: isHeader ? .semibold : .regular))
            .lineSpacing(2)
            .multilineTextAlignment(textAlign(for: col))
            .fixedSize(horizontal: false, vertical: true)
            .textSelection(.enabled)
            .frame(width: innerWidth, alignment: align(for: col))
            .padding(.horizontal, cellPadH)
            .padding(.vertical, isHeader ? headerPadV : bodyPadV)
    }

    /// Computes deterministic per-column widths bounded by `[minColWidth, maxColWidth]` so every cell
    /// wraps against an explicit width rather than collapsing to single-line height inside horizontal scroll.
    private func computeColumnWidths() -> [CGFloat] {
        let colCount = max(headers.count, rows.map(\.count).max() ?? 0)
        guard colCount > 0 else { return [] }

        let minColWidth: CGFloat = 56
        let maxColWidth: CGFloat = colCount <= 2 ? 340 : (colCount == 3 ? 280 : 240)
        var maxNaturalWidths = Array(repeating: minColWidth, count: colCount)

        for col in 0..<headers.count {
            let w = measureUnwrappedWidth(headers[col], isHeader: true)
            if w > maxNaturalWidths[col] { maxNaturalWidths[col] = w }
        }
        for row in rows {
            for col in 0..<row.count {
                let w = measureUnwrappedWidth(row[col], isHeader: false)
                if w > maxNaturalWidths[col] { maxNaturalWidths[col] = w }
            }
        }

        return maxNaturalWidths.map { min(maxColWidth, max(minColWidth, $0)) }
    }

    private func measureUnwrappedWidth(_ attr: AttributedString, isHeader: Bool) -> CGFloat {
        guard !attr.characters.isEmpty else { return 0 }
        let baseFont = NSFont.systemFont(ofSize: fontSize, weight: isHeader ? .semibold : .regular)
        let codeFont = NSFont.monospacedSystemFont(ofSize: max(10, fontSize - 1), weight: isHeader ? .semibold : .regular)
        let fm = NSFontManager.shared
        let nsAttr = NSMutableAttributedString()

        for run in attr.runs {
            let chunk = String(attr[run.range].characters)
            guard !chunk.isEmpty else { continue }
            let intent = run.inlinePresentationIntent ?? []
            var font = intent.contains(.code) ? codeFont : baseFont
            if intent.contains(.stronglyEmphasized) {
                font = fm.convert(font, toHaveTrait: .boldFontMask)
            }
            if intent.contains(.emphasized) {
                font = fm.convert(font, toHaveTrait: .italicFontMask)
            }
            nsAttr.append(NSAttributedString(string: chunk, attributes: [.font: font]))
        }

        let rect = nsAttr.boundingRect(
            with: NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude),
            options: [.usesLineFragmentOrigin, .usesFontLeading]
        )
        return ceil(rect.width) + cellPadH * 2 + 6
    }

    private var markdownTableText: String {
        let colCount = max(headers.count, rows.map(\.count).max() ?? 0)
        guard colCount > 0 else { return "" }
        func cellText(_ attr: AttributedString) -> String {
            String(attr.characters).replacingOccurrences(of: "\n", with: "<br>")
        }
        let headerRow = (0..<colCount).map { $0 < headers.count ? cellText(headers[$0]) : "" }
        let sepRow = (0..<colCount).map { col -> String in
            switch col < alignments.count ? alignments[col] : .leading {
            case .center: return ":---:"
            case .trailing: return "---:"
            case .leading: return "---"
            }
        }
        var lines = [
            "| " + headerRow.joined(separator: " | ") + " |",
            "| " + sepRow.joined(separator: " | ") + " |",
        ]
        for row in rows {
            let cells = (0..<colCount).map { $0 < row.count ? cellText(row[$0]) : "" }
            lines.append("| " + cells.joined(separator: " | ") + " |")
        }
        return lines.joined(separator: "\n")
    }

    private func align(for col: Int) -> Alignment {
        guard col < alignments.count else { return .topLeading }
        switch alignments[col] {
        case .center: return .top
        case .trailing: return .topTrailing
        case .leading: return .topLeading
        }
    }

    private func textAlign(for col: Int) -> TextAlignment {
        guard col < alignments.count else { return .leading }
        switch alignments[col] {
        case .center: return .center
        case .trailing: return .trailing
        case .leading: return .leading
        }
    }
}
