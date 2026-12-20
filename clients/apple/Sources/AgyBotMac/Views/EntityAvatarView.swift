import SwiftUI
import AppKit
import AgyBotCore

struct EntityAvatarView: View {
    let entity: Entity
    let allEntities: [Entity]
    let client: AgyBotAPIClient?
    var size: CGFloat = 36
    var liveRingMode: LiveRingMode = .none

    enum LiveRingMode {
        case none
        case running
        case permission
    }

    @State private var loadedImage: NSImage?
    @State private var pulse = false

    var body: some View {
        let displayImage = entity.avatarUrl.isEmpty
            ? nil
            : (loadedImage ?? AuthenticatedImageCache.shared.cachedAvatar(path: entity.avatarUrl))
        ZStack {
            if entity.kind == .group && entity.avatarUrl.isEmpty {
                groupCollage
            } else if let displayImage {
                Image(nsImage: displayImage)
                    .resizable()
                    .scaledToFill()
                    .frame(width: size, height: size)
                    .clipShape(Circle())
            } else {
                monogramCircle(for: entity, diameter: size)
            }

            if liveRingMode != .none {
                Circle()
                    .strokeBorder(
                        liveRingMode == .permission ? Color.orange : Color(hex: entity.color),
                        lineWidth: 2
                    )
                    .frame(width: size + 5, height: size + 5)
                    .opacity(pulse ? 0.95 : 0.35)
                    .animation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true), value: pulse)
                    .onAppear { pulse = true }
            }
        }
        .frame(width: size, height: size)
        .task(id: entity.avatarUrl) {
            guard !entity.avatarUrl.isEmpty else {
                if loadedImage != nil { loadedImage = nil }
                return
            }
            if let hit = AuthenticatedImageCache.shared.cachedAvatar(path: entity.avatarUrl) {
                if loadedImage !== hit { loadedImage = hit }
                return
            }
            loadedImage = await AuthenticatedImageCache.shared.loadAvatar(
                path: entity.avatarUrl,
                client: client
            )
        }
    }

    private func monogramCircle(for ent: Entity, diameter: CGFloat) -> some View {
        ZStack {
            Circle()
                .fill(
                    LinearGradient(
                        colors: [Color(hex: ent.bg1), Color(hex: ent.bg2)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
            Circle()
                .strokeBorder(Color(hex: ent.color).opacity(0.45), lineWidth: 1)
            Text(ent.short.isEmpty ? String(ent.name.prefix(2)) : ent.short)
                .font(.system(size: max(9, diameter * 0.36), weight: .semibold, design: .rounded))
                .foregroundStyle(Color(hex: ent.color))
                .lineLimit(1)
        }
        .frame(width: diameter, height: diameter)
    }

    private var groupCollage: some View {
        let memberEntities: [Entity] = entity.members.compactMap { id in
            allEntities.first(where: { $0.id == id })
        }
        let tiles = Array(memberEntities.prefix(4))
        let cell = (size - 4) / 2
        return ZStack {
            RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
                .fill(Color(hex: entity.bg1))
            if tiles.isEmpty {
                Image(systemName: "person.2.fill")
                    .font(.system(size: size * 0.42))
                    .foregroundStyle(Color(hex: entity.color))
            } else {
                VStack(spacing: 2) {
                    HStack(spacing: 2) {
                        collageCell(tiles.indices.contains(0) ? tiles[0] : nil, size: cell)
                        collageCell(tiles.indices.contains(1) ? tiles[1] : nil, size: cell)
                    }
                    HStack(spacing: 2) {
                        collageCell(tiles.indices.contains(2) ? tiles[2] : nil, size: cell)
                        collageCell(tiles.indices.contains(3) ? tiles[3] : nil, size: cell)
                    }
                }
            }
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.28, style: .continuous))
    }

    @ViewBuilder
    private func collageCell(_ ent: Entity?, size: CGFloat) -> some View {
        if let ent {
            ZStack {
                RoundedRectangle(cornerRadius: 3, style: .continuous)
                    .fill(Color(hex: ent.bg1))
                Text(String(ent.short.prefix(1)))
                    .font(.system(size: max(7, size * 0.55), weight: .bold))
                    .foregroundStyle(Color(hex: ent.color))
            }
            .frame(width: size, height: size)
        } else {
            Color.clear.frame(width: size, height: size)
        }
    }
}
