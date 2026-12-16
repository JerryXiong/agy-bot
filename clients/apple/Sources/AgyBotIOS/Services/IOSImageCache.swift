import Foundation
import UIKit
import Observation
import AgyBotCore

/// Authenticated UIImage cache for Bearer-protected /api/avatars/* and /api/media?path=... images.
@MainActor
@Observable
final class IOSImageCache {
    private let cache = NSCache<NSString, UIImage>()
    private var inFlight: [String: Task<UIImage?, Never>] = [:]

    init() {
        cache.countLimit = 200
    }

    func cachedImage(for key: String) -> UIImage? {
        cache.object(forKey: key as NSString)
    }

    func cachedAvatar(path: String) -> UIImage? {
        guard !path.isEmpty else { return nil }
        return cachedImage(for: "avatar:\(path)")
    }

    func cachedMedia(absPath: String) -> UIImage? {
        guard !absPath.isEmpty else { return nil }
        return cachedImage(for: "media:\(absPath)")
    }

    func loadAvatar(path: String, client: AgyBotAPIClient?) async -> UIImage? {
        let key = "avatar:\(path)"
        if let hit = cachedImage(for: key) { return hit }
        guard let client, !path.isEmpty else { return nil }
        if let existing = inFlight[key] {
            return await existing.value
        }
        let task = Task<UIImage?, Never> {
            guard let data = try? await client.fetchAvatarData(avatarPath: path),
                  let image = UIImage(data: data) else {
                return nil
            }
            return image
        }
        inFlight[key] = task
        let img = await task.value
        inFlight.removeValue(forKey: key)
        if let img { cache.setObject(img, forKey: key as NSString) }
        return img
    }

    func loadMedia(absPath: String, client: AgyBotAPIClient?) async -> UIImage? {
        let key = "media:\(absPath)"
        if let hit = cachedImage(for: key) { return hit }
        guard let client, !absPath.isEmpty else { return nil }
        if let existing = inFlight[key] {
            return await existing.value
        }
        let task = Task<UIImage?, Never> {
            guard let data = try? await client.fetchMediaData(absPath: absPath),
                  let image = UIImage(data: data) else {
                return nil
            }
            return image
        }
        inFlight[key] = task
        let img = await task.value
        inFlight.removeValue(forKey: key)
        if let img { cache.setObject(img, forKey: key as NSString) }
        return img
    }
}
