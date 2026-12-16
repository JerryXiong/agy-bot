import SwiftUI
import UIKit
import AgyBotCore

/// Pure SwiftUI Markdown & syntax-highlighted code renderer backed by AgyBotCore's MarkdownBlockCache.
struct IOSMarkdownView: View {
    let text: String
    let fontSize: FontSizeLevel
    let client: AgyBotAPIClient?
    let imageCache: IOSImageCache
    let onOpenImage: (String) -> Void
    let onCopied: () -> Void

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let blocks = MarkdownBlockCache.shared.blocks(for: text)
        let localImages = MarkdownBlockCache.shared.localImagePaths(for: text)

        VStack(alignment: .leading, spacing: 14) {
            ForEach(blocks) { block in
                blockView(block)
            }

            if !localImages.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(localImages, id: \.self) { path in
                            IOSMediaThumbnailView(
                                absPath: path,
                                client: client,
                                imageCache: imageCache,
                                onTap: { onOpenImage(path) }
                            )
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func blockView(_ block: MarkdownBlock) -> some View {
        switch block.kind {
        case .heading(let level, let attr):
            let size = headingFontSize(level: level)
            Text(styledInline(attr))
                .font(.system(size: size, weight: .semibold))
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, level <= 2 ? 6 : 3)

        case .paragraph(let attr):
            Text(styledInline(attr))
                .font(.system(size: fontSize.iosBodySize))
                .lineSpacing(fontSize.iosLineSpacing)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)

        case .codeBlock(let lang, let code, let tokens):
            IOSCodeBlockCard(
                language: lang,
                code: code,
                tokens: tokens,
                fontSize: fontSize,
                onCopied: onCopied
            )

        case .blockQuote(let nested):
            HStack(alignment: .top, spacing: 10) {
                RoundedRectangle(cornerRadius: 1.5)
                    .fill(IOSTheme.accent(colorScheme).opacity(0.6))
                    .frame(width: 3)
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(nested) { inner in
                        AnyView(blockView(inner))
                    }
                }
                .foregroundStyle(.secondary)
            }
            .padding(.vertical, 2)

        case .unorderedList(let items):
            VStack(alignment: .leading, spacing: 8) {
                ForEach(items) { item in
                    IOSListRow(
                        marker: item.checkbox == nil ? "•" : (item.checkbox == true ? "☑" : "☐"),
                        item: item,
                        fontSize: fontSize,
                        styledInline: styledInline,
                        renderBlock: { AnyView(blockView($0)) }
                    )
                }
            }

        case .orderedList(let start, let items):
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(items.enumerated()), id: \.element.id) { idx, item in
                    IOSListRow(
                        marker: "\(start + idx).",
                        item: item,
                        fontSize: fontSize,
                        styledInline: styledInline,
                        renderBlock: { AnyView(blockView($0)) }
                    )
                }
            }

        case .table(let headers, let alignments, let rows):
            IOSTableCard(
                headers: headers,
                alignments: alignments,
                rows: rows,
                fontSize: fontSize,
                styledInline: styledInline
            )

        case .thematicBreak:
            Rectangle()
                .fill(IOSTheme.hairline(colorScheme))
                .frame(height: 1)
                .padding(.vertical, 4)
        }
    }

    private func headingFontSize(level: Int) -> CGFloat {
        let base = fontSize.iosBodySize
        switch level {
        case 1: return base + 7
        case 2: return base + 5
        case 3: return base + 3
        default: return base + 1.5
        }
    }

    private func styledInline(_ input: AttributedString) -> AttributedString {
        var out = input
        for run in out.runs {
            let range = run.range
            if let intent = run.inlinePresentationIntent, intent.contains(.code) {
                out[range].font = .system(size: fontSize.iosCodeSize, design: .monospaced)
                out[range].backgroundColor = colorScheme == .dark
                    ? Color.white.opacity(0.09)
                    : Color.black.opacity(0.06)
            }
            if run.link != nil {
                out[range].foregroundColor = IOSTheme.accent(colorScheme)
            }
        }
        return out
    }
}

private struct IOSListRow: View {
    let marker: String
    let item: MarkdownListItem
    let fontSize: FontSizeLevel
    let styledInline: (AttributedString) -> AttributedString
    let renderBlock: (MarkdownBlock) -> AnyView

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Text(marker)
                .font(.system(size: fontSize.iosBodySize, weight: .medium, design: .monospaced))
                .foregroundStyle(.secondary)
                .frame(minWidth: 18, alignment: .trailing)

            VStack(alignment: .leading, spacing: 6) {
                Text(styledInline(item.text))
                    .font(.system(size: fontSize.iosBodySize))
                    .lineSpacing(fontSize.iosLineSpacing)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)

                ForEach(item.children) { child in
                    renderBlock(child)
                }
            }
        }
    }
}

private struct IOSCodeBlockCard: View {
    let language: String?
    let code: String
    let tokens: [SyntaxToken]
    let fontSize: FontSizeLevel
    let onCopied: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    @State private var didCopy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text((language?.isEmpty == false ? language! : "code").uppercased())
                    .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                    .foregroundStyle(IOSTheme.subtleText(colorScheme))

                Spacer()

                Button {
                    UIPasteboard.general.string = code
                    IOSHaptics.impact(.light)
                    didCopy = true
                    onCopied()
                    Task {
                        try? await Task.sleep(for: .seconds(1.5))
                        didCopy = false
                    }
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: didCopy ? "checkmark" : "doc.on.doc")
                        Text(didCopy ? "Copied" : "Copy")
                    }
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(didCopy ? Color.green : IOSTheme.subtleText(colorScheme))
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(IOSTheme.codeHeader(colorScheme))

            ScrollView(.horizontal, showsIndicators: true) {
                Text(highlightedCode())
                    .font(.system(size: fontSize.iosCodeSize, design: .monospaced))
                    .textSelection(.enabled)
                    .padding(14)
            }
            .background(IOSTheme.codeBackground(colorScheme))
        }
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 1)
        )
    }

    private func highlightedCode() -> AttributedString {
        if tokens.isEmpty {
            return AttributedString(code)
        }
        var result = AttributedString()
        for token in tokens {
            var seg = AttributedString(token.text)
            seg.foregroundColor = IOSTheme.syntaxColor(for: token.kind, scheme: colorScheme)
            result.append(seg)
        }
        return result
    }
}

private struct IOSTableCard: View {
    let headers: [AttributedString]
    let alignments: [MarkdownTableAlignment]
    let rows: [[AttributedString]]
    let fontSize: FontSizeLevel
    let styledInline: (AttributedString) -> AttributedString

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        ScrollView(.horizontal, showsIndicators: true) {
            Grid(alignment: .leading, horizontalSpacing: 0, verticalSpacing: 0) {
                GridRow {
                    ForEach(Array(headers.enumerated()), id: \.offset) { colIdx, head in
                        Text(styledInline(head))
                            .font(.system(size: fontSize.iosBodySize - 1.5, weight: .semibold))
                            .frame(maxWidth: 230, alignment: alignment(for: colIdx))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 9)
                            .background(IOSTheme.codeHeader(colorScheme))
                    }
                }
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    Divider()
                    GridRow {
                        ForEach(0..<max(headers.count, row.count), id: \.self) { colIdx in
                            let cell = colIdx < row.count ? row[colIdx] : AttributedString("")
                            Text(styledInline(cell))
                                .font(.system(size: fontSize.iosBodySize - 1.5))
                                .frame(maxWidth: 230, alignment: alignment(for: colIdx))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                        }
                    }
                }
            }
        }
        .background(IOSTheme.codeBackground(colorScheme))
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 1)
        )
    }

    private func alignment(for colIdx: Int) -> Alignment {
        guard colIdx < alignments.count else { return .leading }
        switch alignments[colIdx] {
        case .leading: return .leading
        case .center: return .center
        case .trailing: return .trailing
        }
    }
}

struct IOSMediaThumbnailView: View {
    let absPath: String
    let client: AgyBotAPIClient?
    let imageCache: IOSImageCache
    let onTap: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    @State private var image: UIImage?

    var body: some View {
        Button(action: onTap) {
            Group {
                if let image = image ?? imageCache.cachedMedia(absPath: absPath) {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                } else {
                    ZStack {
                        IOSTheme.elevatedSurface(colorScheme)
                        ProgressView()
                            .scaleEffect(0.75)
                    }
                }
            }
            .frame(width: 140, height: 104)
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
        .task(id: absPath) {
            if let hit = imageCache.cachedMedia(absPath: absPath) {
                image = hit
            } else {
                image = await imageCache.loadMedia(absPath: absPath, client: client)
            }
        }
    }
}
