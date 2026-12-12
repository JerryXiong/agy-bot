import Foundation

enum AppBuildInfo {
    static var shortVersion: String? {
        let raw = (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? ""
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    static var gitCommit: String? {
        let explicit = (Bundle.main.object(forInfoDictionaryKey: "AgyGitCommit") as? String) ?? ""
        let trimmed = explicit.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty { return trimmed }

        let bundleVer = ((Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String) ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if !bundleVer.isEmpty && bundleVer != shortVersion {
            return bundleVer
        }
        return nil
    }

    static var buildTime: String? {
        let raw = (Bundle.main.object(forInfoDictionaryKey: "AgyBuildTime") as? String) ?? ""
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    static func displayVersion(fallbackServerVersion: String? = nil) -> String {
        let ver = shortVersion ?? fallbackServerVersion?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "dev"
        let prefix = ver.hasPrefix("v") || ver == "dev" ? ver : "v\(ver)"
        if let commit = gitCommit {
            return "\(prefix) (\(commit))"
        }
        return prefix
    }

    static func compactBadge(fallbackServerVersion: String? = nil) -> String {
        let ver = shortVersion ?? fallbackServerVersion?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "dev"
        let prefix = ver.hasPrefix("v") || ver == "dev" ? ver : "v\(ver)"
        if let commit = gitCommit {
            return "\(prefix) · \(commit)"
        }
        return prefix
    }
}
