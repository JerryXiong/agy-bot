import SwiftUI
import UIKit
import AgyBotCore

/// Airy Grok-inspired left slide-out drawer: single-column bot/group list, sessions, and host footer.
struct DrawerSidebarView: View {
    @Bindable var store: AppStore
    let imageCache: IOSImageCache
    let onCloseDrawer: () -> Void
    let onOpenSettings: () -> Void
    let onOpenPairing: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    @State private var searchText = ""
    @State private var sessionPendingDelete: BotSession?
    @State private var dayBoundaryTick = 0

    private var sortedEntities: [Entity] {
        store.entities.sorted { lhs, rhs in
            if lhs.sortRank != rhs.sortRank { return lhs.sortRank < rhs.sortRank }
            if lhs.pinned != rhs.pinned { return lhs.pinned && !rhs.pinned }
            return lhs.effectiveTimestamp > rhs.effectiveTimestamp
        }
    }

    private var filteredEntities: [Entity] {
        let q = searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return sortedEntities }
        return sortedEntities.filter {
            $0.name.lowercased().contains(q)
                || $0.role.lowercased().contains(q)
                || $0.lastPreview.lowercased().contains(q)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            // Spacious Search Pill
            HStack(spacing: 9) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 15))
                    .foregroundStyle(IOSTheme.subtleText(colorScheme))
                TextField(store.t(.searchPlaceholder), text: $searchText)
                    .font(.system(size: 15.5))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                if !searchText.isEmpty {
                    Button {
                        searchText = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 15))
                            .foregroundStyle(IOSTheme.subtleText(colorScheme))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .background(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(IOSTheme.elevatedSurface(colorScheme))
            )
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 12)

            ScrollView {
                LazyVStack(alignment: .leading, spacing: 6) {
                    ForEach(filteredEntities) { entity in
                        drawerEntityRow(entity)
                    }

                    if let selected = store.selectedEntity, selected.kind != .group {
                        sessionsSection(for: selected)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 20)
            }

            Divider()

            // Pinned Mac host status & Settings footer
            HStack(spacing: 12) {
                Button {
                    IOSHaptics.impact(.light)
                    if store.activeProfile == nil {
                        onOpenPairing()
                    } else {
                        Task { await store.resumeFromBackground() }
                    }
                } label: {
                    HStack(spacing: 9) {
                        Circle()
                            .fill(statusColor)
                            .frame(width: 9, height: 9)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(store.activeProfile?.name ?? store.t(.iosNoHostTitle))
                                .font(.system(size: 14, weight: .semibold))
                                .lineLimit(1)
                            Text(statusLabel)
                                .font(.system(size: 12))
                                .foregroundStyle(IOSTheme.subtleText(colorScheme))
                                .lineLimit(1)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)

                Button {
                    IOSHaptics.impact(.light)
                    onOpenSettings()
                } label: {
                    Image(systemName: "gearshape")
                        .font(.system(size: 18))
                        .foregroundStyle(.primary)
                        .frame(width: 40, height: 40)
                        .background(
                            Circle()
                                .fill(IOSTheme.elevatedSurface(colorScheme))
                        )
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
        }
        .background(IOSTheme.canvasBackground(colorScheme))
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged)) { _ in
            dayBoundaryTick &+= 1
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in
            dayBoundaryTick &+= 1
        }
        .task(id: store.selectedEntity?.id) {
            if let ent = store.selectedEntity, ent.kind != .group {
                await store.loadSessions(for: ent.id)
            }
        }
        .alert(
            store.t(.iosDeleteSessionBtn),
            isPresented: Binding(
                get: { sessionPendingDelete != nil },
                set: { if !$0 { sessionPendingDelete = nil } }
            )
        ) {
            Button(store.t(.cancel), role: .cancel) { sessionPendingDelete = nil }
            Button(store.t(.delete), role: .destructive) {
                if let s = sessionPendingDelete, let botId = store.selectedEntity?.id {
                    Task { await store.deleteSession(s, for: botId) }
                }
                sessionPendingDelete = nil
            }
        } message: {
            Text(store.t(.iosDeleteSessionConfirm))
        }
    }

    @ViewBuilder
    private func drawerEntityRow(_ entity: Entity) -> some View {
        let isSelected = store.selectedThreadId == entity.id
        let isRunning = store.runningThreadIds.contains(entity.id)

        Button {
            IOSHaptics.impact(.light)
            store.selectThread(entity.id)
            if entity.kind != .group {
                Task { await store.loadSessions(for: entity.id) }
            }
            onCloseDrawer()
        } label: {
            HStack(spacing: 12) {
                IOSEntityAvatarView(
                    entity: entity,
                    client: store.currentAPIClient(),
                    imageCache: imageCache,
                    size: 44,
                    reloadToken: store.connectionStatus == .live ? 1 : 0
                )

                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 5) {
                        Text(entity.name)
                            .font(.system(size: 16, weight: .semibold))
                            .lineLimit(1)
                        if entity.kind == .chief {
                            Image(systemName: "crown.fill")
                                .font(.system(size: 11))
                                .foregroundStyle(.orange)
                        }
                        if isRunning {
                            Circle()
                                .fill(IOSTheme.accent(colorScheme))
                                .frame(width: 7, height: 7)
                        }
                        Spacer(minLength: 4)
                        if !entity.lastTime.isEmpty {
                            let _ = dayBoundaryTick
                            let displayTime = ChatTimestampFormatter.formatRosterTime(
                                iso: entity.lastMessageAt,
                                fallback: entity.lastTime,
                                language: store.language
                            )
                            Text(displayTime)
                                .font(.system(size: 12).monospacedDigit())
                                .foregroundStyle(IOSTheme.subtleText(colorScheme))
                        }
                    }

                    let preview = entity.lastPreview.isEmpty ? entity.role : entity.lastPreview
                    if !preview.isEmpty {
                        Text(preview)
                            .font(.system(size: 14))
                            .foregroundStyle(IOSTheme.subtleText(colorScheme))
                            .lineLimit(1)
                    }
                }

                if entity.unread > 0 {
                    Text("\(min(entity.unread, 99))")
                        .font(.system(size: 11.5, weight: .bold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 2.5)
                        .background(Capsule().fill(IOSTheme.accent(colorScheme)))
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(isSelected ? IOSTheme.elevatedSurface(colorScheme) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func sessionsSection(for entity: Entity) -> some View {
        let sessions = store.sessionsByBot[entity.id] ?? []
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("\(store.t(.iosSessionsSection)) · \(entity.name)")
                    .font(.system(size: 12.5, weight: .semibold))
                    .foregroundStyle(IOSTheme.subtleText(colorScheme))
                Spacer()
                Button {
                    IOSHaptics.impact(.light)
                    Task {
                        await store.startNewSession(for: entity.id)
                        onCloseDrawer()
                    }
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(IOSTheme.accent(colorScheme))
                        .frame(width: 28, height: 28)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
            .padding(.top, 16)

            if sessions.isEmpty {
                Text(store.t(.noArchivedSessions))
                    .font(.system(size: 13.5))
                    .foregroundStyle(IOSTheme.subtleText(colorScheme))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
            } else {
                ForEach(sessions) { session in
                    HStack(spacing: 8) {
                        Button {
                            IOSHaptics.impact(.light)
                            Task {
                                await store.activateSession(session, for: entity.id)
                                onCloseDrawer()
                            }
                        } label: {
                            HStack(spacing: 9) {
                                Image(systemName: session.isActive ? "checkmark.circle.fill" : "bubble.left")
                                    .font(.system(size: 13.5))
                                    .foregroundStyle(session.isActive ? IOSTheme.accent(colorScheme) : IOSTheme.subtleText(colorScheme))
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(session.title.isEmpty ? store.t(.untitledSession) : session.title)
                                        .font(.system(size: 14.5, weight: session.isActive ? .semibold : .regular))
                                        .lineLimit(1)
                                    if !session.lastPreview.isEmpty {
                                        Text(session.lastPreview)
                                            .font(.system(size: 12.5))
                                            .foregroundStyle(IOSTheme.subtleText(colorScheme))
                                            .lineLimit(1)
                                    }
                                }
                                Spacer()
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)

                        if !session.isActive {
                            Button {
                                IOSHaptics.impact(.light)
                                sessionPendingDelete = session
                            } label: {
                                Image(systemName: "trash")
                                    .font(.system(size: 13))
                                    .foregroundStyle(IOSTheme.subtleText(colorScheme))
                                    .frame(width: 30, height: 30)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .fill(session.isActive ? IOSTheme.elevatedSurface(colorScheme).opacity(0.8) : Color.clear)
                    )
                }
            }
        }
    }

    private var statusColor: Color {
        switch store.connectionStatus {
        case .live: return .green
        case .connecting, .probing, .reconnecting: return .orange
        case .authRequired, .offline: return .red
        case .idle: return .gray
        }
    }

    private var statusLabel: String {
        switch store.connectionStatus {
        case .live: return store.t(.statusLive)
        case .connecting, .probing: return store.t(.statusConnecting)
        case .reconnecting: return store.t(.statusReconnecting)
        case .authRequired: return store.t(.statusAuthRequired)
        case .offline: return store.t(.statusOffline)
        case .idle: return store.t(.iosNoHostSubtitle)
        }
    }
}
