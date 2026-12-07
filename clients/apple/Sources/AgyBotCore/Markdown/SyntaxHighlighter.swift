import Foundation

public enum SyntaxTokenKind: Sendable, Equatable, Hashable {
    case plain
    case keyword
    case string
    case comment
    case number
    case typeName
    case property
}

public struct SyntaxToken: Sendable, Equatable, Hashable {
    public let text: String
    public let kind: SyntaxTokenKind

    public init(text: String, kind: SyntaxTokenKind) {
        self.text = text
        self.kind = kind
    }
}

/// Fast, zero-dependency syntax tokenizer for fenced code blocks (macOS & iOS shared).
public enum SyntaxHighlighter {
    private static let commonKeywords: Set<String> = [
        "if", "else", "for", "while", "do", "switch", "case", "default", "break", "continue",
        "return", "try", "catch", "throw", "throws", "finally", "import", "from", "export",
        "as", "in", "is", "true", "false", "null", "nil", "none", "None", "True", "False",
        "async", "await", "new", "delete", "typeof", "void",
    ]

    private static let langKeywords: [String: Set<String>] = [
        "swift": [
            "actor", "associatedtype", "class", "deinit", "enum", "extension", "fileprivate",
            "func", "guard", "init", "inout", "internal", "let", "mutating", "nonisolated",
            "open", "operator", "override", "private", "protocol", "public", "rethrows",
            "self", "Self", "some", "any", "static", "struct", "subscript", "super",
            "typealias", "var", "where", "weak", "unowned", "defer", "repeat",
        ],
        "ts": [
            "const", "let", "var", "function", "class", "interface", "type", "enum",
            "extends", "implements", "readonly", "private", "public", "protected", "static",
            "of", "yield", "declare", "namespace", "keyof", "infer", "undefined",
        ],
        "js": [
            "const", "let", "var", "function", "class", "extends", "static", "of", "yield", "undefined",
        ],
        "py": [
            "def", "class", "lambda", "pass", "raise", "with", "yield", "global", "nonlocal",
            "assert", "del", "elif", "and", "or", "not", "self", "cls", "match",
        ],
        "sh": [
            "then", "fi", "elif", "esac", "done", "function", "local", "export", "readonly",
            "echo", "cd", "set", "unset", "exit", "source", "eval", "exec", "sudo", "curl", "git",
        ],
        "sql": [
            "SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE",
            "CREATE", "TABLE", "INDEX", "ALTER", "DROP", "JOIN", "LEFT", "RIGHT", "INNER",
            "ON", "GROUP", "ORDER", "BY", "LIMIT", "OFFSET", "AND", "OR", "NOT", "NULL",
            "PRIMARY", "KEY", "UNIQUE", "AS", "DISTINCT", "COUNT", "MAX", "MIN", "BEGIN", "COMMIT",
            "select", "from", "where", "insert", "into", "values", "update", "set", "delete",
            "create", "table", "index", "alter", "drop", "join", "on", "order", "by", "limit",
        ],
        "go": [
            "package", "func", "type", "struct", "interface", "map", "chan", "go", "defer",
            "select", "range", "var", "const", "fallthrough", "goto", "make", "len", "cap",
        ],
        "rust": [
            "fn", "let", "mut", "pub", "struct", "enum", "impl", "trait", "mod", "use",
            "match", "loop", "ref", "move", "crate", "super", "self", "Self", "where", "unsafe",
        ],
    ]

    private static func normalizeLang(_ raw: String?) -> String {
        let lower = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        switch lower {
        case "typescript", "tsx", "ts": return "ts"
        case "javascript", "jsx", "mjs", "cjs", "js": return "js"
        case "python", "py": return "py"
        case "bash", "zsh", "shell", "sh": return "sh"
        case "rs", "rust": return "rust"
        case "golang", "go": return "go"
        case "sqlite", "postgres", "mysql", "sql": return "sql"
        case "json", "jsonc": return "json"
        case "yaml", "yml", "toml": return "yaml"
        default: return lower
        }
    }

    public static func tokenize(_ code: String, language: String?) -> [SyntaxToken] {
        guard !code.isEmpty else { return [] }
        let lang = normalizeLang(language)
        let extraKeywords = langKeywords[lang] ?? []
        let hashCommentLangs: Set<String> = ["py", "sh", "yaml"]
        let slashCommentLangs: Set<String> = ["swift", "ts", "js", "go", "rust", "json", "c", "cpp", "java", "kt"]
        let dashCommentLangs: Set<String> = ["sql"]

        let chars = Array(code)
        let n = chars.count
        var i = 0
        var tokens: [SyntaxToken] = []
        var plainBuf = ""

        func flushPlain() {
            if !plainBuf.isEmpty {
                tokens.append(SyntaxToken(text: plainBuf, kind: .plain))
                plainBuf.removeAll(keepingCapacity: true)
            }
        }

        while i < n {
            let ch = chars[i]

            // Line comments: //, #, --
            if ch == "/" && i + 1 < n && chars[i + 1] == "/" && (slashCommentLangs.contains(lang) || lang.isEmpty) {
                flushPlain()
                let start = i
                while i < n && chars[i] != "\n" { i += 1 }
                tokens.append(SyntaxToken(text: String(chars[start..<i]), kind: .comment))
                continue
            }
            if ch == "/" && i + 1 < n && chars[i + 1] == "*" && (slashCommentLangs.contains(lang) || lang.isEmpty) {
                flushPlain()
                let start = i
                i += 2
                while i + 1 < n && !(chars[i] == "*" && chars[i + 1] == "/") { i += 1 }
                if i + 1 < n { i += 2 } else { i = n }
                tokens.append(SyntaxToken(text: String(chars[start..<i]), kind: .comment))
                continue
            }
            if ch == "#" && hashCommentLangs.contains(lang) {
                flushPlain()
                let start = i
                while i < n && chars[i] != "\n" { i += 1 }
                tokens.append(SyntaxToken(text: String(chars[start..<i]), kind: .comment))
                continue
            }
            if ch == "-" && i + 1 < n && chars[i + 1] == "-" && dashCommentLangs.contains(lang) {
                flushPlain()
                let start = i
                while i < n && chars[i] != "\n" { i += 1 }
                tokens.append(SyntaxToken(text: String(chars[start..<i]), kind: .comment))
                continue
            }

            // Strings ("...", '...', `...`)
            if ch == "\"" || ch == "'" || ch == "`" {
                flushPlain()
                let quote = ch
                let start = i
                i += 1
                while i < n {
                    if chars[i] == "\\" && i + 1 < n {
                        i += 2
                        continue
                    }
                    if chars[i] == quote {
                        i += 1
                        break
                    }
                    if chars[i] == "\n" && quote != "`" {
                        break
                    }
                    i += 1
                }
                let rawStr = String(chars[start..<i])
                // JSON keys ("foo":) highlight as property
                var kind: SyntaxTokenKind = .string
                if lang == "json" && quote == "\"" {
                    var j = i
                    while j < n && (chars[j] == " " || chars[j] == "\t") { j += 1 }
                    if j < n && chars[j] == ":" { kind = .property }
                }
                tokens.append(SyntaxToken(text: rawStr, kind: kind))
                continue
            }

            // Numbers
            if ch.isNumber && (i == 0 || (!chars[i - 1].isLetter && chars[i - 1] != "_")) {
                flushPlain()
                let start = i
                i += 1
                while i < n && (chars[i].isNumber || chars[i] == "." || chars[i] == "_" || chars[i] == "x" || chars[i] == "X" || ("a"..."f").contains(chars[i]) || ("A"..."F").contains(chars[i])) {
                    i += 1
                }
                tokens.append(SyntaxToken(text: String(chars[start..<i]), kind: .number))
                continue
            }

            // Identifiers / Keywords / Types / @attributes
            if ch.isLetter || ch == "_" || ch == "@" {
                let start = i
                i += 1
                while i < n && (chars[i].isLetter || chars[i].isNumber || chars[i] == "_") {
                    i += 1
                }
                let word = String(chars[start..<i])
                if ch == "@" && word.count > 1 {
                    flushPlain()
                    tokens.append(SyntaxToken(text: word, kind: .keyword))
                } else if lang != "json" && (extraKeywords.contains(word) || commonKeywords.contains(word)) {
                    flushPlain()
                    tokens.append(SyntaxToken(text: word, kind: .keyword))
                } else if lang != "json" && lang != "sh" && ch.isUppercase && word.count > 1 {
                    flushPlain()
                    tokens.append(SyntaxToken(text: word, kind: .typeName))
                } else {
                    plainBuf.append(word)
                }
                continue
            }

            plainBuf.append(ch)
            i += 1
        }

        flushPlain()
        return tokens
    }
}
