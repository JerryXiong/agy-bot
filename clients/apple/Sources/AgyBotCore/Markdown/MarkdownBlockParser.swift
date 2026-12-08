import Foundation
import Markdown

public struct MarkdownListItem: Sendable, Equatable, Identifiable {
    public let id: String
    public let text: AttributedString
    public let checkbox: Bool?
    public let children: [MarkdownBlock]

    public init(id: String, text: AttributedString, checkbox: Bool? = nil, children: [MarkdownBlock] = []) {
        self.id = id
        self.text = text
        self.checkbox = checkbox
        self.children = children
    }
}

public enum MarkdownTableAlignment: Sendable, Equatable {
    case leading
    case center
    case trailing
}

public enum MarkdownBlockKind: Sendable, Equatable {
    case heading(level: Int, text: AttributedString)
    case paragraph(text: AttributedString)
    case codeBlock(language: String?, code: String, tokens: [SyntaxToken])
    case blockQuote(blocks: [MarkdownBlock])
    case unorderedList(items: [MarkdownListItem])
    case orderedList(startIndex: Int, items: [MarkdownListItem])
    case table(headers: [AttributedString], alignments: [MarkdownTableAlignment], rows: [[AttributedString]])
    case thematicBreak
}

public struct MarkdownBlock: Sendable, Equatable, Identifiable {
    public let id: String
    public let kind: MarkdownBlockKind

    public init(id: String, kind: MarkdownBlockKind) {
        self.id = id
        self.kind = kind
    }
}

/// Thread-safe LRU cache over apple/swift-markdown parsed blocks for 120Hz scrolling & streaming.
public final class MarkdownBlockCache: @unchecked Sendable {
    public static let shared = MarkdownBlockCache(capacity: 256)

    private struct CacheKey: Hashable {
        let count: Int
        let hashValueKey: Int
        let prefix: String
        let suffix: String

        init(_ text: String) {
            self.count = text.utf8.count
            self.hashValueKey = text.hashValue
            self.prefix = String(text.prefix(48))
            self.suffix = String(text.suffix(48))
        }
    }

    private let capacity: Int
    private let lock = NSLock()
    private var entries: [CacheKey: [MarkdownBlock]] = [:]
    private var order: [CacheKey] = []
    private var imagePathEntries: [CacheKey: [String]] = [:]
    private var imagePathOrder: [CacheKey] = []

    public init(capacity: Int = 256) {
        self.capacity = max(16, capacity)
    }

    public func localImagePaths(for markdown: String) -> [String] {
        guard markdown.contains("/") else { return [] }
        let key = CacheKey(markdown)
        if let hit = lock.withLock({ imagePathEntries[key] }) {
            return hit
        }
        let extracted = MarkdownBlockParser.extractLocalImagePaths(from: markdown)
        lock.withLock {
            if imagePathEntries[key] == nil {
                imagePathOrder.append(key)
                if imagePathOrder.count > capacity, let evicted = imagePathOrder.first {
                    imagePathOrder.removeFirst()
                    imagePathEntries.removeValue(forKey: evicted)
                }
            }
            imagePathEntries[key] = extracted
        }
        return extracted
    }

    public func blocks(for markdown: String) -> [MarkdownBlock] {
        let key = CacheKey(markdown)
        if let hit = lock.withLock({ entries[key] }) {
            return hit
        }
        let parsed = MarkdownBlockParser.parse(markdown)
        lock.withLock {
            if entries[key] == nil {
                order.append(key)
                if order.count > capacity {
                    let evicted = order.removeFirst()
                    entries.removeValue(forKey: evicted)
                }
            }
            entries[key] = parsed
        }
        return parsed
    }

    public func clear() {
        lock.withLock {
            entries.removeAll()
            order.removeAll()
        }
    }
}

public enum MarkdownBlockParser {
    private static let localImageRegex: NSRegularExpression? = try? NSRegularExpression(
        pattern: #"(?:file://)?(/(?:Users|home|tmp|var|private)/[^\s"'`<>()\[\]]+\.(?:png|jpe?g|webp|gif|svg|avif))"#,
        options: [.caseInsensitive]
    )

    public static func parse(_ raw: String) -> [MarkdownBlock] {
        let normalized = preprocessTableBoundaries(raw.replacingOccurrences(of: "\r\n", with: "\n"))
        guard !normalized.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return []
        }
        // Keep DocC block-directive & Doxygen options disabled: leading `@mention` lines
        // (e.g. `@Chief ...` or `@行程官 ...`) would otherwise parse as BlockDirective nodes
        // whose `format()` drops everything on the line after `@mention`.
        let doc = Document(parsing: normalized)
        return convertChildren(Array(doc.children), idPrefix: "b")
    }

    /// Inserts a blank line before a GFM pipe table when an LLM omits it after a paragraph,
    /// ensuring cmark-gfm parses the table block instead of merging it into the paragraph.
    private static func preprocessTableBoundaries(_ text: String) -> String {
        guard text.contains("|") else { return text }
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
        var out: [String] = []
        out.reserveCapacity(lines.count + 4)
        var activeFence: Character?
        var activeFenceLen = 0

        for i in lines.indices {
            let line = lines[i]
            let trimmedLead = line.drop(while: { $0 == " " })
            let leadSpaces = line.count - trimmedLead.count

            if leadSpaces <= 3, let first = trimmedLead.first, (first == "`" || first == "~") {
                let runLen = trimmedLead.prefix(while: { $0 == first }).count
                if runLen >= 3 {
                    if let fence = activeFence {
                        if fence == first, runLen >= activeFenceLen,
                           trimmedLead.dropFirst(runLen).trimmingCharacters(in: .whitespaces).isEmpty {
                            activeFence = nil
                            activeFenceLen = 0
                        }
                    } else {
                        activeFence = first
                        activeFenceLen = runLen
                    }
                    out.append(line)
                    continue
                }
            }

            if activeFence == nil,
               i + 1 < lines.count,
               isTableHeaderCandidate(line),
               isTableSeparatorLine(lines[i + 1]),
               let prev = out.last {
                let prevTrim = prev.trimmingCharacters(in: .whitespaces)
                let prevIsBlockPrefix = prevTrim.hasPrefix(">")
                if !prevTrim.isEmpty && !prevIsBlockPrefix && !isTableSeparatorLine(prev) && !isLikelyTableRow(prev) {
                    out.append("")
                }
            }

            out.append(line)
        }

        return out.joined(separator: "\n")
    }

    private static func isTableHeaderCandidate(_ line: String) -> Bool {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        return !trimmed.isEmpty && !trimmed.hasPrefix(">") && trimmed.contains("|")
    }

    private static func isLikelyTableRow(_ line: String) -> Bool {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        return trimmed.hasPrefix("|") || trimmed.hasSuffix("|")
    }

    private static func isTableSeparatorLine(_ line: String) -> Bool {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard !trimmed.hasPrefix(">"), trimmed.contains("|"), trimmed.contains("-") else { return false }
        var body = trimmed
        if body.hasPrefix("|") { body.removeFirst() }
        if body.hasSuffix("|") { body.removeLast() }
        let segments = body.split(separator: "|", omittingEmptySubsequences: false)
        guard !segments.isEmpty else { return false }
        for seg in segments {
            let cell = seg.trimmingCharacters(in: .whitespaces)
            guard !cell.isEmpty else { return false }
            var chars = cell[...]
            if chars.first == ":" { chars.removeFirst() }
            if chars.last == ":" { chars.removeLast() }
            guard !chars.isEmpty, chars.allSatisfy({ $0 == "-" }) else { return false }
        }
        return true
    }

    public static func extractLocalImagePaths(from text: String) -> [String] {
        guard let regex = localImageRegex, !text.isEmpty else { return [] }
        let nsRange = NSRange(text.startIndex..<text.endIndex, in: text)
        let matches = regex.matches(in: text, options: [], range: nsRange)
        var seen = Set<String>()
        var results: [String] = []
        for match in matches {
            guard match.numberOfRanges >= 2, let range = Range(match.range(at: 1), in: text) else { continue }
            let cleaned = String(text[range]).trimmingCharacters(in: CharacterSet(charactersIn: ".,;:!?)"))
            if !cleaned.isEmpty && !seen.contains(cleaned) {
                seen.insert(cleaned)
                results.append(cleaned)
                if results.count >= 6 { break }
            }
        }
        return results
    }

    private static func convertChildren(_ children: [any Markup], idPrefix: String) -> [MarkdownBlock] {
        var out: [MarkdownBlock] = []
        for (idx, child) in children.enumerated() {
            let blockId = "\(idPrefix)_\(idx)"
            switch child {
            case let heading as Heading:
                let attr = renderInlines(Array(heading.children))
                out.append(MarkdownBlock(id: blockId, kind: .heading(level: heading.level, text: attr)))

            case let paragraph as Paragraph:
                let attr = renderInlines(Array(paragraph.children))
                out.append(MarkdownBlock(id: blockId, kind: .paragraph(text: attr)))

            case let codeBlock as CodeBlock:
                let cleanCode = codeBlock.code.hasSuffix("\n") ? String(codeBlock.code.dropLast()) : codeBlock.code
                let lang = codeBlock.language?.trimmingCharacters(in: .whitespacesAndNewlines)
                let tokens = SyntaxHighlighter.tokenize(cleanCode, language: lang)
                out.append(MarkdownBlock(id: blockId, kind: .codeBlock(language: lang, code: cleanCode, tokens: tokens)))

            case let quote as BlockQuote:
                let nested = convertChildren(Array(quote.children), idPrefix: "\(blockId)_q")
                out.append(MarkdownBlock(id: blockId, kind: .blockQuote(blocks: nested)))

            case let list as UnorderedList:
                let items = convertListItems(Array(list.listItems), idPrefix: "\(blockId)_ul")
                out.append(MarkdownBlock(id: blockId, kind: .unorderedList(items: items)))

            case let list as OrderedList:
                let items = convertListItems(Array(list.listItems), idPrefix: "\(blockId)_ol")
                out.append(MarkdownBlock(id: blockId, kind: .orderedList(startIndex: Int(list.startIndex), items: items)))

            case let table as Table:
                let headers = Array(table.head.cells).map { renderInlines(Array($0.children)) }
                let alignments: [MarkdownTableAlignment] = table.columnAlignments.map { align in
                    switch align {
                    case .center: return .center
                    case .right: return .trailing
                    default: return .leading
                    }
                }
                let rows = Array(table.body.rows).map { row in
                    Array(row.cells).map { renderInlines(Array($0.children)) }
                }
                out.append(MarkdownBlock(id: blockId, kind: .table(headers: headers, alignments: alignments, rows: rows)))

            case is ThematicBreak:
                out.append(MarkdownBlock(id: blockId, kind: .thematicBreak))

            case let htmlBlock as HTMLBlock:
                let text = htmlBlock.rawHTML.trimmingCharacters(in: .whitespacesAndNewlines)
                if !text.isEmpty {
                    out.append(MarkdownBlock(id: blockId, kind: .paragraph(text: AttributedString(text))))
                }

            default:
                let plain = child.format().trimmingCharacters(in: .whitespacesAndNewlines)
                if !plain.isEmpty {
                    out.append(MarkdownBlock(id: blockId, kind: .paragraph(text: AttributedString(plain))))
                }
            }
        }
        return out
    }

    private static func convertListItems(_ items: [ListItem], idPrefix: String) -> [MarkdownListItem] {
        items.enumerated().map { idx, item in
            let itemId = "\(idPrefix)_\(idx)"
            let children = Array(item.children)
            var leadText = AttributedString()
            var nestedMarkup: [any Markup] = []

            if let firstPara = children.first as? Paragraph {
                leadText = renderInlines(Array(firstPara.children))
                nestedMarkup = Array(children.dropFirst())
            } else {
                nestedMarkup = children
            }

            let checked: Bool?
            switch item.checkbox {
            case .checked: checked = true
            case .unchecked: checked = false
            case nil: checked = nil
            }

            let nestedBlocks = convertChildren(nestedMarkup, idPrefix: "\(itemId)_sub")
            return MarkdownListItem(id: itemId, text: leadText, checkbox: checked, children: nestedBlocks)
        }
    }

    private static func renderInlines(_ nodes: [any Markup]) -> AttributedString {
        var result = AttributedString()
        for node in nodes {
            result.append(renderInlineNode(node))
        }
        return result
    }

    private static func renderInlineNode(_ node: any Markup) -> AttributedString {
        switch node {
        case let text as Text:
            return AttributedString(text.string)

        case is SoftBreak:
            return AttributedString("\n")

        case is LineBreak:
            return AttributedString("\n")

        case let code as InlineCode:
            var attr = AttributedString(code.code)
            attr.inlinePresentationIntent = .code
            return attr

        case let strong as Strong:
            var attr = renderInlines(Array(strong.children))
            applyIntent(.stronglyEmphasized, to: &attr)
            return attr

        case let em as Emphasis:
            var attr = renderInlines(Array(em.children))
            applyIntent(.emphasized, to: &attr)
            return attr

        case let strike as Strikethrough:
            var attr = renderInlines(Array(strike.children))
            applyIntent(.strikethrough, to: &attr)
            return attr

        case let link as Link:
            var attr = renderInlines(Array(link.children))
            if attr.characters.isEmpty, let dest = link.destination {
                attr = AttributedString(dest)
            }
            if let dest = link.destination, let url = URL(string: dest) {
                attr.link = url
            }
            return attr

        case let image as Image:
            let alt = image.plainText.isEmpty ? (image.source ?? "image") : image.plainText
            var attr = AttributedString("[\(alt)]")
            if let src = image.source, let url = URL(string: src) {
                attr.link = url
            }
            return attr

        case let html as InlineHTML:
            if isHTMLBreak(html.rawHTML) {
                return AttributedString("\n")
            }
            return AttributedString(html.rawHTML)

        default:
            return renderInlines(Array(node.children))
        }
    }

    private static func isHTMLBreak(_ raw: String) -> Bool {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard trimmed.hasPrefix("<br"), trimmed.hasSuffix(">") else { return false }
        let inner = trimmed.dropFirst(3).dropLast().trimmingCharacters(in: .whitespacesAndNewlines)
        return inner.isEmpty || inner == "/"
    }

    private static func applyIntent(_ intent: InlinePresentationIntent, to attr: inout AttributedString) {
        for run in attr.runs {
            let range = run.range
            var merged = run.inlinePresentationIntent ?? InlinePresentationIntent()
            merged.insert(intent)
            attr[range].inlinePresentationIntent = merged
        }
    }
}
