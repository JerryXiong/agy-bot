import Foundation
import AppKit
import AgyBotCore

/// Authenticated NSImage cache for Bearer-protected /api/avatars/* and /api/media?path=... images.
@MainActor
final class AuthenticatedImageCache {
    static let shared = AuthenticatedImageCache()

    private let cache = NSCache<NSString, NSImage>()
    private var inFlight: [String: Task<NSImage?, Never>] = [:]

    private init() {
        cache.countLimit = 120
        cache.totalCostLimit = 64 * 1024 * 1024
    }

    func cachedImage(for key: String) -> NSImage? {
        cache.object(forKey: key as NSString)
    }

    func cachedAvatar(path: String) -> NSImage? {
        guard !path.isEmpty else { return nil }
        return cache.object(forKey: "avatar::\(path)" as NSString)
    }

    func cachedMedia(absPath: String) -> NSImage? {
        guard !absPath.isEmpty else { return nil }
        return cache.object(forKey: "media::\(absPath)" as NSString)
    }

    func loadAvatar(path: String, client: AgyBotAPIClient?) async -> NSImage? {
        guard !path.isEmpty, let client else { return nil }
        let key = "avatar::\(path)"
        if let hit = cache.object(forKey: key as NSString) { return hit }
        if let existing = inFlight[key] { return await existing.value }

        let task = Task<NSImage?, Never> {
            guard let data = try? await client.fetchAvatarData(avatarPath: path),
                  let image = NSImage(data: data) else {
                return nil
            }
            return image
        }
        inFlight[key] = task
        let img = await task.value
        inFlight.removeValue(forKey: key)
        if let img {
            cache.setObject(img, forKey: key as NSString)
        }
        return img
    }

    func loadMedia(absPath: String, client: AgyBotAPIClient?) async -> NSImage? {
        guard !absPath.isEmpty, let client else { return nil }
        let key = "media::\(absPath)"
        if let hit = cache.object(forKey: key as NSString) { return hit }
        if let existing = inFlight[key] { return await existing.value }

        let task = Task<NSImage?, Never> {
            guard let data = try? await client.fetchMediaData(absPath: absPath),
                  let image = NSImage(data: data) else {
                return nil
            }
            return image
        }
        inFlight[key] = task
        let img = await task.value
        inFlight.removeValue(forKey: key)
        if let img {
            cache.setObject(img, forKey: key as NSString)
        }
        return img
    }

    func clear() {
        cache.removeAllObjects()
    }
}
