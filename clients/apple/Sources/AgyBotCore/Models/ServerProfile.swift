import Foundation

public enum ServerProfileKind: String, Codable, Sendable, Equatable {
    case local
    case remote
}

public struct ServerProfile: Codable, Sendable, Equatable, Identifiable, Hashable {
    public let id: String
    public var name: String
    public var baseURL: String
    public var kind: ServerProfileKind
    public var deviceId: String?
    public var deviceName: String?
    public var tokenPrefix: String?
    public var requiresToken: Bool
    public var lastConnectedAt: Date?

    public init(
        id: String = UUID().uuidString,
        name: String,
        baseURL: String,
        kind: ServerProfileKind,
        deviceId: String? = nil,
        deviceName: String? = nil,
        tokenPrefix: String? = nil,
        requiresToken: Bool = false,
        lastConnectedAt: Date? = nil
    ) {
        self.id = id
        self.name = name
        self.baseURL = Self.normalizeBaseURL(baseURL) ?? baseURL
        self.kind = kind
        self.deviceId = deviceId
        self.deviceName = deviceName
        self.tokenPrefix = tokenPrefix
        self.requiresToken = requiresToken
        self.lastConnectedAt = lastConnectedAt
    }

    public static func defaultLocal(port: Int = 8790) -> ServerProfile {
        ServerProfile(
            id: "local-default-\(port)",
            name: "Local Host (127.0.0.1:\(port))",
            baseURL: "http://127.0.0.1:\(port)",
            kind: .local,
            requiresToken: false
        )
    }

    public static func normalizeBaseURL(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, var components = URLComponents(string: trimmed) else { return nil }
        let scheme = (components.scheme ?? "").lowercased()
        guard scheme == "http" || scheme == "https", let host = components.host, !host.isEmpty else {
            return nil
        }
        components.scheme = scheme
        components.query = nil
        components.fragment = nil
        guard let url = components.url else { return nil }
        return url.absoluteString.replacingOccurrences(of: "/+$", with: "", options: .regularExpression)
    }

    public var hostDisplay: String {
        guard let url = URL(string: baseURL), let host = url.host else { return baseURL }
        if let port = url.port {
            return "\(host):\(port)"
        }
        return host
    }
}

public struct ParsedPairingURI: Sendable, Equatable {
    public let version: Int
    public let baseURL: String
    public let code: String
    public let hostName: String?

    public init(version: Int, baseURL: String, code: String, hostName: String?) {
        self.version = version
        self.baseURL = baseURL
        self.code = code
        self.hostName = hostName
    }
}

public enum PairingURIError: Error, LocalizedError, Equatable, Sendable {
    case invalidScheme
    case unsupportedVersion(Int)
    case missingOrInvalidURL
    case missingCode

    public var errorDescription: String? {
        switch self {
        case .invalidScheme:
            return "Invalid pairing URI (expected agybot://pair?...)"
        case .unsupportedVersion(let v):
            return "Unsupported pairing protocol version: \(v)"
        case .missingOrInvalidURL:
            return "Pairing URI is missing a valid http:// or https:// server URL"
        case .missingCode:
            return "Pairing URI is missing a pairing code"
        }
    }
}

public enum PairingURIParser {
    public static func parse(_ raw: String) throws -> ParsedPairingURI {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let components = URLComponents(string: trimmed),
              components.scheme?.lowercased() == "agybot",
              components.host?.lowercased() == "pair" else {
            throw PairingURIError.invalidScheme
        }

        let items = components.queryItems ?? []
        func value(_ name: String) -> String? {
            items.first(where: { $0.name == name })?.value?.trimmingCharacters(in: .whitespacesAndNewlines)
        }

        let version = Int(value("v") ?? "1") ?? 1
        guard version == 1 else {
            throw PairingURIError.unsupportedVersion(version)
        }

        guard let rawURL = value("url"), let normalizedURL = ServerProfile.normalizeBaseURL(rawURL) else {
            throw PairingURIError.missingOrInvalidURL
        }

        guard let code = value("code"), code.count >= 8 else {
            throw PairingURIError.missingCode
        }

        let hostName = value("host").flatMap { $0.isEmpty ? nil : $0 }
        return ParsedPairingURI(version: version, baseURL: normalizedURL, code: code, hostName: hostName)
    }
}
