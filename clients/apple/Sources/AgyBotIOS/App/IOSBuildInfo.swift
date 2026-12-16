import Foundation

enum IOSBuildInfo {
    static var shortVersion: String {
        (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0.3.3"
    }

    static var buildNumber: String {
        (Bundle.main.infoDictionary?["CFBundleVersion"] as? String) ?? "1"
    }

    static var gitCommit: String {
        let raw = (Bundle.main.infoDictionary?["AgyGitCommit"] as? String) ?? ""
        return raw.isEmpty ? "dev" : raw
    }

    static var buildTime: String {
        let raw = (Bundle.main.infoDictionary?["AgyBuildTime"] as? String) ?? ""
        return raw.isEmpty ? "local" : raw
    }
}
