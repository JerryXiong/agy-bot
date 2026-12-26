package com.jerryxiong.agybot.util

sealed class MarkdownBlock {
    data class Heading(val level: Int, val text: String) : MarkdownBlock()
    data class Paragraph(val text: String) : MarkdownBlock()
    data class CodeBlock(val language: String, val code: String) : MarkdownBlock()
    data class Quote(val text: String) : MarkdownBlock()
    data class BulletList(val items: List<String>, val ordered: Boolean = false) : MarkdownBlock()
    data class Table(val headers: List<String>, val rows: List<List<String>>) : MarkdownBlock()
    data object HorizontalRule : MarkdownBlock()
}

enum class SyntaxTokenKind {
    PLAIN, KEYWORD, STRING, COMMENT, NUMBER, TYPE_NAME, PROPERTY
}

data class SyntaxToken(val text: String, val kind: SyntaxTokenKind)

object MarkdownParser {
    private val headingRe = Regex("^(#{1,4})\\s+(.+)$")
    private val fenceOpenRe = Regex("^```([A-Za-z0-9_+.#-]*).*$")
    private val hrRe = Regex("^(?:[-*_]\\s*){3,}$")
    private val unorderedListRe = Regex("^\\s*[-*•+]\\s+(.+)$")
    private val orderedListRe = Regex("^\\s*\\d+[.)]\\s+(.+)$")
    private val tableSepRe = Regex("^\\|?\\s*:?-{2,}:?\\s*(?:\\|\\s*:?-{2,}:?\\s*)+\\|?$")

    fun parse(markdown: String): List<MarkdownBlock> {
        if (markdown.isBlank()) return emptyList()
        val lines = markdown.replace("\r\n", "\n").split("\n")
        val blocks = mutableListOf<MarkdownBlock>()
        var i = 0

        while (i < lines.size) {
            val line = lines[i]
            val trimmed = line.trim()

            if (trimmed.isEmpty()) {
                i += 1
                continue
            }

            // 1. Fenced code block (streaming-safe: closes cleanly at EOF if still streaming)
            val fenceMatch = fenceOpenRe.matchEntire(trimmed)
            if (fenceMatch != null) {
                val lang = fenceMatch.groupValues[1].trim()
                val codeLines = mutableListOf<String>()
                i += 1
                while (i < lines.size && !lines[i].trim().startsWith("```")) {
                    codeLines.add(lines[i])
                    i += 1
                }
                if (i < lines.size && lines[i].trim().startsWith("```")) {
                    i += 1
                }
                blocks.add(MarkdownBlock.CodeBlock(language = lang, code = codeLines.joinToString("\n")))
                continue
            }

            // 2. Horizontal rule
            if (hrRe.matches(trimmed)) {
                blocks.add(MarkdownBlock.HorizontalRule)
                i += 1
                continue
            }

            // 3. Heading
            val hMatch = headingRe.matchEntire(trimmed)
            if (hMatch != null) {
                blocks.add(
                    MarkdownBlock.Heading(
                        level = hMatch.groupValues[1].length,
                        text = hMatch.groupValues[2].trim(),
                    )
                )
                i += 1
                continue
            }

            // 4. GFM Table
            if (line.contains('|') && i + 1 < lines.size && tableSepRe.matches(lines[i + 1].trim())) {
                val headers = splitTableRow(line)
                i += 2
                val rows = mutableListOf<List<String>>()
                while (i < lines.size && lines[i].contains('|') && lines[i].trim().isNotEmpty()) {
                    rows.add(splitTableRow(lines[i]))
                    i += 1
                }
                blocks.add(MarkdownBlock.Table(headers = headers, rows = rows))
                continue
            }

            // 5. Blockquote
            if (trimmed.startsWith(">")) {
                val quoteLines = mutableListOf<String>()
                while (i < lines.size && lines[i].trim().startsWith(">")) {
                    quoteLines.add(lines[i].trim().removePrefix(">").trimStart())
                    i += 1
                }
                blocks.add(MarkdownBlock.Quote(quoteLines.joinToString("\n")))
                continue
            }

            // 6. Unordered / Ordered List
            if (unorderedListRe.matches(line)) {
                val items = mutableListOf<String>()
                while (i < lines.size) {
                    val m = unorderedListRe.matchEntire(lines[i]) ?: break
                    items.add(m.groupValues[1].trim())
                    i += 1
                }
                blocks.add(MarkdownBlock.BulletList(items = items, ordered = false))
                continue
            }
            if (orderedListRe.matches(line)) {
                val items = mutableListOf<String>()
                while (i < lines.size) {
                    val m = orderedListRe.matchEntire(lines[i]) ?: break
                    items.add(m.groupValues[1].trim())
                    i += 1
                }
                blocks.add(MarkdownBlock.BulletList(items = items, ordered = true))
                continue
            }

            // 7. Paragraph
            val paraLines = mutableListOf<String>()
            while (i < lines.size) {
                val cur = lines[i]
                val curTrim = cur.trim()
                if (curTrim.isEmpty() ||
                    fenceOpenRe.matches(curTrim) ||
                    headingRe.matches(curTrim) ||
                    hrRe.matches(curTrim) ||
                    curTrim.startsWith(">") ||
                    unorderedListRe.matches(cur) ||
                    orderedListRe.matches(cur) ||
                    (cur.contains('|') && i + 1 < lines.size && tableSepRe.matches(lines[i + 1].trim()))
                ) {
                    break
                }
                paraLines.add(cur)
                i += 1
            }
            if (paraLines.isNotEmpty()) {
                blocks.add(MarkdownBlock.Paragraph(paraLines.joinToString("\n")))
            } else {
                // Failsafe progress guarantee
                blocks.add(MarkdownBlock.Paragraph(line))
                i += 1
            }
        }
        return blocks
    }

    private fun splitTableRow(row: String): List<String> {
        val clean = row.trim().removePrefix("|").removeSuffix("|")
        return clean.split('|').map { it.trim().replace("<br>", "\n", ignoreCase = true) }
    }
}

object SyntaxHighlighter {
    private val keywords = setOf(
        "fun", "val", "var", "class", "object", "interface", "enum", "sealed", "data",
        "return", "if", "else", "when", "for", "while", "try", "catch", "finally", "throw",
        "import", "package", "private", "public", "internal", "override", "suspend", "async",
        "await", "function", "const", "let", "export", "default", "from", "new", "true", "false",
        "null", "nil", "None", "def", "lambda", "with", "as", "in", "not", "and", "or",
        "struct", "func", "guard", "actor", "protocol", "extension", "static", "final", "void",
    )

    private val tokenRe = Regex(
        """(//[^\n]*|#[^\n]*|/\*[\s\S]*?\*/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|(\b[A-Z][A-Za-z0-9_]*\b)|(\b[a-z_][A-Za-z0-9_]*\b)"""
    )

    fun tokenize(code: String): List<SyntaxToken> {
        if (code.isEmpty()) return emptyList()
        val out = mutableListOf<SyntaxToken>()
        var cursor = 0
        for (m in tokenRe.findAll(code)) {
            if (m.range.first > cursor) {
                out.add(SyntaxToken(code.substring(cursor, m.range.first), SyntaxTokenKind.PLAIN))
            }
            val text = m.value
            val kind = when {
                m.groups[1] != null -> SyntaxTokenKind.COMMENT
                m.groups[2] != null -> SyntaxTokenKind.STRING
                m.groups[3] != null -> SyntaxTokenKind.NUMBER
                m.groups[4] != null -> SyntaxTokenKind.TYPE_NAME
                m.groups[5] != null && text in keywords -> SyntaxTokenKind.KEYWORD
                else -> SyntaxTokenKind.PLAIN
            }
            out.add(SyntaxToken(text, kind))
            cursor = m.range.last + 1
        }
        if (cursor < code.length) {
            out.add(SyntaxToken(code.substring(cursor), SyntaxTokenKind.PLAIN))
        }
        return out
    }
}
