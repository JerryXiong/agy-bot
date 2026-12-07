import SwiftUI
import AgyBotCore

struct SettingsView: View {
    @Bindable var store: AppStore

    var body: some View {
        TabView {
            connectionsTab
                .tabItem { Label(store.t(.settingsConnections), systemImage: "network") }

            appearanceTab
                .tabItem { Label(store.t(.settingsAppearance), systemImage: "paintbrush") }

            shortcutsTab
                .tabItem { Label(store.t(.settingsShortcuts), systemImage: "keyboard") }

            notificationsAndCacheTab
                .tabItem { Label(store.t(.settingsNotifications), systemImage: "bell.badge") }
        }
        .padding(16)
    }

    private var connectionsTab: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(store.t(.serverProfiles))
                    .font(.headline)
                Spacer()
                Button {
                    store.showOnboardingSheet = true
                } label: {
                    Label(store.t(.addServer), systemImage: "plus")
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
            }

            List {
                ForEach(store.profiles) { profile in
                    HStack(spacing: 10) {
                        Image(systemName: profile.kind == .local ? "desktopcomputer" : "globe")
                            .foregroundStyle(profile.id == store.activeProfileId ? .green : .secondary)
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(profile.name).font(.system(size: 13, weight: .semibold))
                                if profile.id == store.activeProfileId {
                                    Text(store.t(.statusLive))
                                        .font(.caption2.weight(.semibold))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 1)
                                        .background(Capsule().fill(Color.green.opacity(0.16)))
                                        .foregroundStyle(.green)
                                }
                            }
                            Text(profile.baseURL)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        if profile.id != store.activeProfileId {
                            Button(store.t(.connectNow)) {
                                Task { await store.connect(to: profile) }
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }
                        Button(role: .destructive) {
                            Task { await store.removeProfile(profile) }
                        } label: {
                            Image(systemName: "trash")
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(.red)
                    }
                    .padding(.vertical, 3)
                }
            }
            .listStyle(.inset(alternatesRowBackgrounds: true))
        }
    }

    private var appearanceTab: some View {
        Form {
            Picker(store.t(.appearanceLabel), selection: $store.appearance) {
                Text(store.t(.appearanceSystem)).tag(AppAppearance.system)
                Text(store.t(.appearanceLight)).tag(AppAppearance.light)
                Text(store.t(.appearanceDark)).tag(AppAppearance.dark)
            }
            .pickerStyle(.segmented)

            Picker(store.t(.fontSizeLabel), selection: $store.fontSize) {
                Text(store.t(.fontSizeCompact)).tag(FontSizeLevel.compact)
                Text(store.t(.fontSizeStandard)).tag(FontSizeLevel.standard)
                Text(store.t(.fontSizeComfortable)).tag(FontSizeLevel.comfortable)
                Text(store.t(.fontSizeLarge)).tag(FontSizeLevel.large)
            }
            .pickerStyle(.segmented)

            Picker(store.t(.languageLabel), selection: $store.language) {
                Text(store.t(.languageSystem)).tag(AppLanguage.system)
                Text("English").tag(AppLanguage.en)
                Text("简体中文").tag(AppLanguage.zh)
            }
        }
        .formStyle(.grouped)
    }

    private var shortcutsTab: some View {
        Form {
            Picker(store.t(.hotkeyLabel), selection: $store.hotkeyPreset) {
                Text(store.t(.hotkeyOptionSpace)).tag(HotkeyPreset.optionSpace)
                Text(store.t(.hotkeyCmdShiftA)).tag(HotkeyPreset.commandShiftA)
                Text(store.t(.hotkeyDisabled)).tag(HotkeyPreset.disabled)
            }
            Text(store.t(.hotkeyHint))
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .formStyle(.grouped)
    }

    private var notificationsAndCacheTab: some View {
        Form {
            Section(store.t(.settingsNotifications)) {
                Toggle(store.t(.notifEnable), isOn: $store.notificationsEnabled)
                Toggle(store.t(.notifSound), isOn: $store.notificationSoundEnabled)
                Toggle(store.t(.notifDockBadge), isOn: $store.dockBadgeEnabled)
            }
            Section(store.t(.settingsCache)) {
                Button(role: .destructive) {
                    Task {
                        AuthenticatedImageCache.shared.clear()
                        await store.clearLocalCache()
                    }
                } label: {
                    Label(store.t(.clearLocalCache), systemImage: "internaldrive")
                }
            }
        }
        .formStyle(.grouped)
    }
}
