import SwiftUI
import AgyBotCore

/// Grok-style floating top bar: circular drawer button | floating bot pill | circular new-chat button.
struct TopBarView: View {
    @Bindable var store: AppStore
    let imageCache: IOSImageCache
    let onToggleDrawer: () -> Void
    let onOpenQuickSwitcher: () -> Void

    @Environment(\.colorScheme) private var colorScheme

    private var hasBackgroundUnreadOrPerm: Bool {
        let current = store.selectedThreadId
        let hasUnread = store.entities.contains { $0.id != current && $0.unread > 0 }
        let hasPerm = store.pendingPermissions.values.contains {
            let tid = $0.threadId.isEmpty ? ($0.botId ?? "") : $0.threadId
            return tid != current
        }
        return hasUnread || hasPerm
    }

    var body: some View {
        HStack(spacing: 10) {
            Button {
                IOSHaptics.impact(.light)
                onToggleDrawer()
            } label: {
                ZStack(alignment: .topTrailing) {
                    Image(systemName: "line.3.horizontal")
                        .font(.system(size: 17, weight: .medium))
                        .foregroundStyle(.primary)
                        .frame(width: 40, height: 40)
                        .background(
                            Circle()
                                .fill(IOSTheme.floatingControlBg(colorScheme))
                                .shadow(color: IOSTheme.floatingControlShadow(colorScheme), radius: 8, y: 2)
                        )
                        .overlay(
                            Circle()
                                .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 0.75)
                        )

                    if hasBackgroundUnreadOrPerm {
                        Circle()
                            .fill(IOSTheme.accent(colorScheme))
                            .frame(width: 8, height: 8)
                            .offset(x: -2, y: 2)
                    }
                }
            }
            .buttonStyle(.plain)

            if let entity = store.selectedEntity {
                Button {
                    IOSHaptics.impact(.light)
                    onOpenQuickSwitcher()
                } label: {
                    HStack(spacing: 8) {
                        IOSEntityAvatarView(
                            entity: entity,
                            client: store.currentAPIClient(),
                            imageCache: imageCache,
                            size: 26,
                            reloadToken: store.connectionStatus == .live ? 1 : 0
                        )
                        Text(entity.name)
                            .font(.system(size: 15.5, weight: .semibold))
                            .lineLimit(1)
                        Image(systemName: "chevron.down")
                            .font(.system(size: 10.5, weight: .semibold))
                            .foregroundStyle(IOSTheme.subtleText(colorScheme))
                    }
                    .padding(.leading, 7)
                    .padding(.trailing, 13)
                    .padding(.vertical, 7)
                    .background(
                        Capsule(style: .continuous)
                            .fill(IOSTheme.floatingControlBg(colorScheme))
                            .shadow(color: IOSTheme.floatingControlShadow(colorScheme), radius: 8, y: 2)
                    )
                    .overlay(
                        Capsule(style: .continuous)
                            .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 0.75)
                    )
                }
                .buttonStyle(.plain)
            } else {
                Text(store.t(.appName))
                    .font(.system(size: 17, weight: .semibold))
            }

            Spacer(minLength: 8)

            if let entity = store.selectedEntity, entity.kind != .group {
                Button {
                    IOSHaptics.impact(.medium)
                    Task { await store.startNewSession(for: entity.id) }
                } label: {
                    Image(systemName: "square.and.pencil")
                        .font(.system(size: 16.5, weight: .medium))
                        .foregroundStyle(.primary)
                        .frame(width: 40, height: 40)
                        .background(
                            Circle()
                                .fill(IOSTheme.floatingControlBg(colorScheme))
                                .shadow(color: IOSTheme.floatingControlShadow(colorScheme), radius: 8, y: 2)
                        )
                        .overlay(
                            Circle()
                                .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 0.75)
                        )
                }
                .buttonStyle(.plain)
                .disabled(store.currentAPIClient() == nil)
            } else {
                Button {
                    IOSHaptics.impact(.light)
                    onOpenQuickSwitcher()
                } label: {
                    Image(systemName: "info.circle")
                        .font(.system(size: 16.5, weight: .medium))
                        .foregroundStyle(.primary)
                        .frame(width: 40, height: 40)
                        .background(
                            Circle()
                                .fill(IOSTheme.floatingControlBg(colorScheme))
                                .shadow(color: IOSTheme.floatingControlShadow(colorScheme), radius: 8, y: 2)
                        )
                        .overlay(
                            Circle()
                                .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 0.75)
                        )
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 16)
        .frame(height: 58)
        .background(IOSTheme.canvasBackground(colorScheme))
    }
}
