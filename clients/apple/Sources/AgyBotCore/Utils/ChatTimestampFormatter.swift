import Foundation

public enum ChatTimestampFormatter: Sendable {
    private static let enShortMonths = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]
    private static let zhShortWeekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]
    private static let enShortWeekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

    /// Parses an ISO-8601 timestamp string (with or without fractional seconds).
    public static func parseISO(_ raw: String) -> Date? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        if let date = try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(trimmed) {
            return date
        }
        if let date = try? Date.ISO8601FormatStyle(includingFractionalSeconds: false).parse(trimmed) {
            return date
        }
        return nil
    }

    /// Returns a `"YYYY-MM-DD"` key in the given local calendar/timezone for day grouping.
    public static func localDayKey(iso: String, calendar: Calendar = .current) -> String? {
        guard let date = parseISO(iso) else { return nil }
        let comps = calendar.dateComponents([.year, .month, .day], from: date)
        guard let year = comps.year, let month = comps.month, let day = comps.day else { return nil }
        return String(format: "%04d-%02d-%02d", year, month, day)
    }

    /// Formats a message bubble timestamp: `HH:mm` today, `Yesterday HH:mm` / `昨天 HH:mm` yesterday,
    /// `MM/dd HH:mm` same year, `yyyy/MM/dd HH:mm` cross-year; falls back to `fallback` when unparseable.
    public static func formatMessageTime(
        iso: String,
        fallback: String = "",
        language: AppLanguage = .en,
        now: Date = Date(),
        calendar: Calendar = .current
    ) -> String {
        guard let date = parseISO(iso) else { return fallback }
        let hm = calendar.dateComponents([.hour, .minute], from: date)
        let hhmm = String(format: "%02d:%02d", hm.hour ?? 0, hm.minute ?? 0)

        let dayDelta = calendar.dateComponents(
            [.day],
            from: calendar.startOfDay(for: date),
            to: calendar.startOfDay(for: now)
        ).day ?? 0
        if dayDelta == 0 {
            return hhmm
        }
        let isZh = language.resolvedCode == "zh"
        if dayDelta == 1 {
            return isZh ? "昨天 \(hhmm)" : "Yesterday \(hhmm)"
        }

        let dateComps = calendar.dateComponents([.year, .month, .day], from: date)
        let nowYear = calendar.component(.year, from: now)
        let year = dateComps.year ?? nowYear
        let month = dateComps.month ?? 1
        let day = dateComps.day ?? 1
        if year == nowYear {
            return String(format: "%02d/%02d %@", month, day, hhmm)
        }
        return String(format: "%04d/%02d/%02d %@", year, month, day, hhmm)
    }

    /// Formats a full local `YYYY-MM-DD HH:mm:ss` timestamp suitable for hover tooltips.
    public static func formatFullTimestamp(
        iso: String,
        calendar: Calendar = .current
    ) -> String? {
        guard let date = parseISO(iso) else { return nil }
        let comps = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        return String(
            format: "%04d-%02d-%02d %02d:%02d:%02d",
            comps.year ?? 0,
            comps.month ?? 0,
            comps.day ?? 0,
            comps.hour ?? 0,
            comps.minute ?? 0,
            comps.second ?? 0
        )
    }

    /// Formats a centered chat-stream date divider (`Today` / `Yesterday` / `Dec 13` / `Dec 13, 2025` or ZH equivalents).
    public static func formatDayDivider(
        iso: String,
        language: AppLanguage,
        now: Date = Date(),
        calendar: Calendar = .current
    ) -> String? {
        guard let date = parseISO(iso) else { return nil }
        let dayDelta = calendar.dateComponents(
            [.day],
            from: calendar.startOfDay(for: date),
            to: calendar.startOfDay(for: now)
        ).day ?? 0
        let isZh = language.resolvedCode == "zh"

        if dayDelta == 0 {
            return isZh ? "今天" : "Today"
        }
        if dayDelta == 1 {
            return isZh ? "昨天" : "Yesterday"
        }

        let dateComps = calendar.dateComponents([.year, .month, .day], from: date)
        let nowYear = calendar.component(.year, from: now)
        let year = dateComps.year ?? nowYear
        let month = max(1, min(12, dateComps.month ?? 1))
        let day = dateComps.day ?? 1
        let monthName = enShortMonths[month - 1]

        if year == nowYear {
            return isZh ? "\(month)月\(day)日" : "\(monthName) \(day)"
        }
        return isZh ? "\(year)年\(month)月\(day)日" : "\(monthName) \(day), \(year)"
    }

    /// Formats a compact sidebar roster timestamp (`HH:mm` / `Yesterday` / weekday / `MM/dd` / `yyyy/MM/dd`).
    public static func formatRosterTime(
        iso: String,
        fallback: String = "",
        language: AppLanguage,
        now: Date = Date(),
        calendar: Calendar = .current
    ) -> String {
        guard let date = parseISO(iso) else { return fallback }
        let dayDelta = calendar.dateComponents(
            [.day],
            from: calendar.startOfDay(for: date),
            to: calendar.startOfDay(for: now)
        ).day ?? 0
        let isZh = language.resolvedCode == "zh"

        if dayDelta == 0 {
            let hm = calendar.dateComponents([.hour, .minute], from: date)
            return String(format: "%02d:%02d", hm.hour ?? 0, hm.minute ?? 0)
        }
        if dayDelta == 1 {
            return isZh ? "昨天" : "Yesterday"
        }
        if (2...6).contains(dayDelta) {
            let weekdayIdx = max(1, min(7, calendar.component(.weekday, from: date))) - 1
            return isZh ? zhShortWeekdays[weekdayIdx] : enShortWeekdays[weekdayIdx]
        }

        let dateComps = calendar.dateComponents([.year, .month, .day], from: date)
        let nowYear = calendar.component(.year, from: now)
        let year = dateComps.year ?? nowYear
        let month = dateComps.month ?? 1
        let day = dateComps.day ?? 1

        if year == nowYear {
            return String(format: "%02d/%02d", month, day)
        }
        return String(format: "%04d/%02d/%02d", year, month, day)
    }

    public struct DatedChatMessage: Identifiable, Sendable {
        public let message: ChatMessage
        public let dayDividerLabel: String?
        public var id: String { message.id }

        public init(message: ChatMessage, dayDividerLabel: String?) {
            self.message = message
            self.dayDividerLabel = dayDividerLabel
        }
    }

    /// Precomputes day-divider annotations in O(N) without array subscripting inside SwiftUI `ForEach`.
    public static func annotateDayDividers(
        _ messages: [ChatMessage],
        language: AppLanguage,
        now: Date = Date(),
        calendar: Calendar = .current
    ) -> [DatedChatMessage] {
        var result: [DatedChatMessage] = []
        result.reserveCapacity(messages.count)
        var lastDayKey: String?
        for msg in messages {
            let dayKey = localDayKey(iso: msg.createdAt, calendar: calendar)
            var dividerLabel: String?
            if let dayKey, dayKey != lastDayKey {
                dividerLabel = formatDayDivider(
                    iso: msg.createdAt,
                    language: language,
                    now: now,
                    calendar: calendar
                )
                lastDayKey = dayKey
            }
            result.append(DatedChatMessage(message: msg, dayDividerLabel: dividerLabel))
        }
        return result
    }
}
