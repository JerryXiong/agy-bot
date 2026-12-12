import Foundation

public enum SlashCommandAction: String, Sendable, Equatable, Hashable {
    case newSession
    case resetThread
    case stopRun
}

public struct SlashCommand: Sendable, Equatable, Identifiable, Hashable {
    public var id: String { trigger }
    public let trigger: String
    public let action: SlashCommandAction
    public let iconName: String
    public let titleKey: L10nKey
    public let subtitleKey: L10nKey
    public let allowInGroup: Bool
    public let requiresActiveRun: Bool

    public init(
        trigger: String,
        action: SlashCommandAction,
        iconName: String,
        titleKey: L10nKey,
        subtitleKey: L10nKey,
        allowInGroup: Bool = true,
        requiresActiveRun: Bool = false
    ) {
        self.trigger = trigger
        self.action = action
        self.iconName = iconName
        self.titleKey = titleKey
        self.subtitleKey = subtitleKey
        self.allowInGroup = allowInGroup
        self.requiresActiveRun = requiresActiveRun
    }
}

/// Extensible slash command registry for the composer `/` palette.
public enum SlashCommandCatalog {
    public static let all: [SlashCommand] = [
        SlashCommand(
            trigger: "/new",
            action: .newSession,
            iconName: "sparkles.rectangle.stack",
            titleKey: .cmdNewSessionTitle,
            subtitleKey: .cmdNewSessionDesc,
            allowInGroup: false,
            requiresActiveRun: false
        ),
        SlashCommand(
            trigger: "/reset",
            action: .resetThread,
            iconName: "arrow.counterclockwise",
            titleKey: .cmdResetTitle,
            subtitleKey: .cmdResetDesc,
            allowInGroup: true,
            requiresActiveRun: false
        ),
        SlashCommand(
            trigger: "/stop",
            action: .stopRun,
            iconName: "stop.circle",
            titleKey: .cmdStopTitle,
            subtitleKey: .cmdStopDesc,
            allowInGroup: true,
            requiresActiveRun: true
        ),
    ]

    public static func matching(
        query: String,
        entityKind: EntityKind,
        hasActiveRun: Bool
    ) -> [SlashCommand] {
        let cleaned = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let prefix = cleaned.hasPrefix("/") ? String(cleaned.dropFirst()) : cleaned
        return all.filter { cmd in
            if entityKind == .group && !cmd.allowInGroup { return false }
            if cmd.requiresActiveRun && !hasActiveRun { return false }
            if prefix.isEmpty { return true }
            let bare = String(cmd.trigger.dropFirst()).lowercased()
            return bare.hasPrefix(prefix) || bare.contains(prefix)
        }
    }

    public static func exactMatch(for rawInput: String) -> SlashCommand? {
        let trimmed = rawInput.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if trimmed == "/clear" {
            return all.first(where: { $0.action == .resetThread })
        }
        if trimmed == "/new session" || trimmed == "/new-session" || trimmed == "/new" {
            return all.first(where: { $0.action == .newSession })
        }
        return all.first(where: { $0.trigger.lowercased() == trimmed })
    }
}
