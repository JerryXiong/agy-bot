import SwiftUI
import UIKit
import AgyBotCore

/// Renders an Entity avatar (authenticated Mac image or clean monogram badge).
struct IOSEntityAvatarView: View {
    let entity: Entity
    let client: AgyBotAPIClient?
    let imageCache: IOSImageCache
    var size: CGFloat = 34
    var reloadToken: Int = 0

    @State private var loadedImage: UIImage?

    var body: some View {
        ZStack {
            if let img = loadedImage ?? imageCache.cachedAvatar(path: entity.avatarUrl) {
                Image(uiImage: img)
                    .resizable()
                    .scaledToFill()
            } else {
                LinearGradient(
                    colors: [Color(hex: entity.bg1), Color(hex: entity.bg2)],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
                if entity.kind == .group {
                    Image(systemName: "person.2.fill")
                        .font(.system(size: size * 0.42, weight: .semibold))
                        .foregroundStyle(Color(hex: entity.color))
                } else {
                    Text(entity.short.isEmpty ? String(entity.name.prefix(2)) : entity.short)
                        .font(.system(size: size * 0.36, weight: .bold, design: .rounded))
                        .foregroundStyle(.white)
                }
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(
            Circle()
                .strokeBorder(Color.white.opacity(0.14), lineWidth: 0.5)
        )
        .task(id: "\(entity.id):\(entity.avatarUrl):\(reloadToken)") {
            guard !entity.avatarUrl.isEmpty else {
                loadedImage = nil
                return
            }
            if let hit = imageCache.cachedAvatar(path: entity.avatarUrl) {
                loadedImage = hit
                return
            }
            loadedImage = await imageCache.loadAvatar(path: entity.avatarUrl, client: client)
        }
    }
}
