import Foundation
import Security

public protocol SecretStoring: Sendable {
    func saveToken(_ token: String, for account: String) throws
    func loadToken(for account: String) -> String?
    func deleteToken(for account: String)
}

public enum KeychainError: Error, LocalizedError, Sendable {
    case unexpectedStatus(OSStatus)

    public var errorDescription: String? {
        switch self {
        case .unexpectedStatus(let status):
            return "Keychain operation failed (OSStatus \(status))"
        }
    }
}

/// Standard Keychain store compatible with ad-hoc signed macOS apps and iOS apps.
public final class KeychainSecretStore: SecretStoring {
    private let service: String

    public init(service: String = "com.jerryxiong.agybot.token") {
        self.service = service
    }

    public func saveToken(_ token: String, for account: String) throws {
        let data = Data(token.utf8)
        let baseQuery: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(baseQuery as CFDictionary)

        var insertQuery = baseQuery
        insertQuery[kSecValueData as String] = data
        insertQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(insertQuery as CFDictionary, nil)
        guard status == errSecSuccess else {
            throw KeychainError.unexpectedStatus(status)
        }
    }

    public func loadToken(for account: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }

    public func deleteToken(for account: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
    }
}

/// Thread-safe in-memory secret store for deterministic unit tests.
public final class InMemorySecretStore: SecretStoring, @unchecked Sendable {
    private let lock = NSLock()
    private var storage: [String: String] = [:]

    public init() {}

    public func saveToken(_ token: String, for account: String) throws {
        lock.withLock { storage[account] = token }
    }

    public func loadToken(for account: String) -> String? {
        lock.withLock { storage[account] }
    }

    public func deleteToken(for account: String) {
        lock.withLock { _ = storage.removeValue(forKey: account) }
    }
}
