import Foundation
import AgyBotCore

enum ManagedSidecarError: LocalizedError {
    case bundleSidecarMissing
    case nodeNotFound(foundVersion: String?)
    case startupFailed(String)

    var errorDescription: String? {
        switch self {
        case .bundleSidecarMissing:
            return "Built-in sidecar runtime not found in app bundle. Install the Agy Bot plugin or pair a remote host."
        case .nodeNotFound(let found):
            if let found, !found.isEmpty {
                return "Node.js >= 22.13 is required for the built-in engine (found \(found)). Run 'brew install node' or connect to a remote host."
            }
            return "Node.js >= 22.13 not found. Install Node ('brew install node') to run locally without the plugin, or pair a remote host."
        case .startupFailed(let detail):
            return "Built-in Agy Bot engine failed to start: \(detail)"
        }
    }
}

/// Hybrid Managed Sidecar supervisor for standalone AgyBot.app launches.
/// Only spawns the bundled zero-dependency Node sidecar when no external plugin sidecar is already listening on :8790.
@MainActor
final class ManagedSidecarManager {
    static let shared = ManagedSidecarManager()

    private var process: Process?
    private var activePort: Int = 8790
    private var logFileHandle: FileHandle?

    private init() {}

    var isRunning: Bool {
        process?.isRunning == true
    }

    func ensureStarted(preferredPort: Int = 8790) async -> Result<Int, Error> {
        // 1. Reuse if our managed process is already alive and healthy on the requested port
        if let proc = process, proc.isRunning {
            if activePort == preferredPort, await probeHealth(port: activePort, timeout: 1.5) {
                return .success(activePort)
            }
            stop()
        }

        // 2. Locate bundled sidecar entrypoint
        guard let mainMjs = locateSidecarEntrypoint() else {
            return .failure(ManagedSidecarError.bundleSidecarMissing)
        }

        // 3. Locate Node >= 22.13 on user's Mac (GUI apps don't inherit interactive zsh PATH)
        let nodeCheck = await Task.detached(priority: .userInitiated) {
            Self.discoverCompatibleNode()
        }.value

        guard let nodeBin = nodeCheck.path else {
            return .failure(ManagedSidecarError.nodeNotFound(foundVersion: nodeCheck.incompatibleVersion))
        }

        // 4. Spawn bundled sidecar on preferredPort sharing ~/.gemini/antigravity/sidecar_data/agy-bot
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodeBin)
        proc.arguments = [mainMjs.path]
        proc.currentDirectoryURL = mainMjs.deletingLastPathComponent()

        var env = ProcessInfo.processInfo.environment
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let extraPaths = [
            "\(home)/.local/bin",
            "/opt/homebrew/bin",
            "/usr/local/bin",
            URL(fileURLWithPath: nodeBin).deletingLastPathComponent().path,
            "/usr/bin",
            "/bin",
            "/usr/sbin",
            "/sbin",
        ]
        let existingPath = env["PATH"] ?? ""
        let mergedPath = (extraPaths + existingPath.split(separator: ":").map(String.init))
            .reduce(into: [String]()) { acc, item in
                if !item.isEmpty && !acc.contains(item) { acc.append(item) }
            }
            .joined(separator: ":")
        env["PATH"] = mergedPath
        env["AGY_BOT_STANDALONE_PORT"] = String(preferredPort)
        env.removeValue(forKey: "ANTIGRAVITY_SIDECAR_WEB_PORT")
        proc.environment = env

        let logHandle = openSidecarLogFile()
        self.logFileHandle = logHandle
        if let logHandle {
            proc.standardOutput = logHandle
            proc.standardError = logHandle
        } else {
            proc.standardOutput = FileHandle.nullDevice
            proc.standardError = FileHandle.nullDevice
        }

        do {
            try proc.run()
        } catch {
            return .failure(ManagedSidecarError.startupFailed(error.localizedDescription))
        }

        self.process = proc
        self.activePort = preferredPort

        // 5. Wait up to 6s for /api/health
        for _ in 0..<40 {
            if !proc.isRunning {
                let code = proc.terminationStatus
                self.process = nil
                return .failure(ManagedSidecarError.startupFailed("Process exited with code \(code)"))
            }
            if await probeHealth(port: preferredPort, timeout: 1.0) {
                return .success(preferredPort)
            }
            try? await Task.sleep(nanoseconds: 150_000_000)
        }

        stop()
        return .failure(ManagedSidecarError.startupFailed("Timed out waiting for 127.0.0.1:\(preferredPort)/api/health"))
    }

    func restart() async -> Result<Int, Error> {
        let port = activePort
        stop()
        try? await Task.sleep(nanoseconds: 250_000_000)
        return await ensureStarted(preferredPort: port)
    }

    func stop() {
        guard let proc = process else { return }
        if proc.isRunning {
            proc.terminate()
            let deadline = Date().addingTimeInterval(0.8)
            while proc.isRunning && Date() < deadline {
                Thread.sleep(forTimeInterval: 0.05)
            }
            if proc.isRunning {
                kill(proc.processIdentifier, SIGKILL)
            }
        }
        process = nil
        try? logFileHandle?.close()
        logFileHandle = nil
    }

    private func probeHealth(port: Int, timeout: TimeInterval) async -> Bool {
        guard let url = URL(string: "http://127.0.0.1:\(port)") else { return false }
        let client = AgyBotAPIClient(baseURL: url)
        if let health = try? await client.health(timeout: timeout), health.ok {
            return true
        }
        return false
    }

    private func locateSidecarEntrypoint() -> URL? {
        if let resURL = Bundle.main.resourceURL {
            let bundled = resURL.appendingPathComponent("sidecar/sidecars/client/main.mjs")
            if FileManager.default.fileExists(atPath: bundled.path) {
                return bundled
            }
        }
        // Development fallback when launched via `swift run` from repo
        let cwd = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
        for candidate in [
            cwd.appendingPathComponent("sidecars/client/main.mjs"),
            cwd.appendingPathComponent("../../sidecars/client/main.mjs").standardized,
        ] {
            if FileManager.default.fileExists(atPath: candidate.path) {
                return candidate
            }
        }
        return nil
    }

    private func openSidecarLogFile() -> FileHandle? {
        let fm = FileManager.default
        let logsDir = fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs/AgyBot", isDirectory: true)
        try? fm.createDirectory(at: logsDir, withIntermediateDirectories: true)
        let logURL = logsDir.appendingPathComponent("managed-sidecar.log")
        if !fm.fileExists(atPath: logURL.path) {
            fm.createFile(atPath: logURL.path, contents: nil)
        }
        guard let handle = try? FileHandle(forWritingTo: logURL) else { return nil }
        _ = try? handle.seekToEnd()
        return handle
    }

    private nonisolated static func discoverCompatibleNode() -> (path: String?, incompatibleVersion: String?) {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser.path
        var candidates: [String] = [
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "\(home)/.volta/bin/node",
            "\(home)/.mise/shims/node",
            "\(home)/.local/share/mise/shims/node",
            "\(home)/.asdf/shims/node",
        ]

        // Scan nvm & fnm installations (newest version first)
        for versionsRoot in [
            "\(home)/.nvm/versions/node",
            "\(home)/.fnm/node-versions",
        ] {
            if let entries = try? fm.contentsOfDirectory(atPath: versionsRoot) {
                let sorted = entries.sorted { $0.localizedStandardCompare($1) == .orderedDescending }
                for entry in sorted {
                    let p1 = "\(versionsRoot)/\(entry)/bin/node"
                    let p2 = "\(versionsRoot)/\(entry)/installation/bin/node"
                    if fm.isExecutableFile(atPath: p1) { candidates.append(p1) }
                    if fm.isExecutableFile(atPath: p2) { candidates.append(p2) }
                }
            }
        }

        if let pathEnv = ProcessInfo.processInfo.environment["PATH"] {
            for dir in pathEnv.split(separator: ":") {
                candidates.append("\(dir)/node")
            }
        }

        var seen = Set<String>()
        var foundIncompatible: String?
        for path in candidates {
            guard !seen.contains(path), fm.isExecutableFile(atPath: path) else { continue }
            seen.insert(path)
            if let version = readNodeVersion(path: path) {
                if isNodeVersionSupported(version) {
                    return (path, nil)
                } else if foundIncompatible == nil {
                    foundIncompatible = version
                }
            }
        }
        return (nil, foundIncompatible)
    }

    private nonisolated static func readNodeVersion(path: String) -> String? {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: path)
        proc.arguments = ["-v"]
        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = FileHandle.nullDevice
        do {
            try proc.run()
            proc.waitUntilExit()
            guard proc.terminationStatus == 0 else { return nil }
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            return String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
        } catch {
            return nil
        }
    }

    private nonisolated static func isNodeVersionSupported(_ raw: String) -> Bool {
        let cleaned = raw.hasPrefix("v") ? String(raw.dropFirst()) : raw
        let parts = cleaned.split(separator: ".").compactMap { Int($0) }
        guard parts.count >= 2 else { return false }
        let major = parts[0]
        let minor = parts[1]
        return major > 22 || (major == 22 && minor >= 13)
    }
}
