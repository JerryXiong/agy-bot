import SwiftUI
import AgyBotCore

/// Lightweight iPhone settings sheet: Mac host profiles, appearance/font/language/speech, and cache/about.
struct IOSSettingsSheet: View {
    @Bindable var store: AppStore
    let onOpenPairing: () -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        NavigationStack {
            Form {
                Section(store.t(.serverProfiles)) {
                    ForEach(store.profiles) { profile in
                        let isActive = profile.id == store.activeProfileId
                        Button {
                            IOSHaptics.impact(.light)
                            Task { await store.connect(to: profile) }
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(profile.name)
                                        .font(.system(size: 14.5, weight: .semibold))
                                        .foregroundStyle(.primary)
                                    Text(profile.baseURL)
                                        .font(.system(size: 11.5, design: .monospaced))
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                }
                                Spacer()
                                if isActive {
                                    Image(systemName: "checkmark.circle.fill")
                                        .foregroundStyle(IOSTheme.accent(colorScheme))
                                }
                            }
                        }
                        .swipeActions(edge: .trailing) {
                            Button(role: .destructive) {
                                Task { await store.removeProfile(profile) }
                            } label: {
                                Label(store.t(.delete), systemImage: "trash")
                            }
                        }
                    }

                    Button {
                        dismiss()
                        onOpenPairing()
                    } label: {
                        Label(store.t(.iosPairAnotherMac), systemImage: "qrcode.viewfinder")
                    }
                }

                Section(store.t(.settingsAppearance)) {
                    Picker(store.t(.appearanceLabel), selection: $store.appearance) {
                        Text(store.t(.appearanceSystem)).tag(AppAppearance.system)
                        Text(store.t(.appearanceLight)).tag(AppAppearance.light)
                        Text(store.t(.appearanceDark)).tag(AppAppearance.dark)
                    }

                    Picker(store.t(.fontSizeLabel), selection: $store.fontSize) {
                        Text(store.t(.fontSizeCompact)).tag(FontSizeLevel.compact)
                        Text(store.t(.fontSizeStandard)).tag(FontSizeLevel.standard)
                        Text(store.t(.fontSizeComfortable)).tag(FontSizeLevel.comfortable)
                        Text(store.t(.fontSizeLarge)).tag(FontSizeLevel.large)
                    }

                    Picker(store.t(.languageLabel), selection: $store.language) {
                        Text(store.t(.languageSystem)).tag(AppLanguage.system)
                        Text("English").tag(AppLanguage.en)
                        Text("简体中文").tag(AppLanguage.zh)
                    }
                }

                Section(store.t(.settingsVoiceInput)) {
                    Picker(store.t(.voiceLocaleLabel), selection: $store.speechLocale) {
                        ForEach(SpeechLocale.allCases) { loc in
                            Text(loc.nativeDisplayName).tag(loc)
                        }
                    }
                }

                Section(store.t(.iosAppInfoSection)) {
                    HStack {
                        Text("iOS Client")
                        Spacer()
                        Text("v\(IOSBuildInfo.shortVersion) (\(IOSBuildInfo.gitCommit))")
                            .foregroundStyle(.secondary)
                            .font(.system(size: 13, design: .monospaced))
                    }
                    if !store.serverVersion.isEmpty {
                        HStack {
                            Text(store.t(.aboutEngineVersion))
                            Spacer()
                            Text("v\(store.serverVersion)")
                                .foregroundStyle(.secondary)
                                .font(.system(size: 13, design: .monospaced))
                        }
                    }
                    Button(role: .destructive) {
                        IOSHaptics.impact(.medium)
                        Task { await store.clearLocalCache() }
                    } label: {
                        Text(store.t(.clearLocalCache))
                    }
                }

                Section {
                    HStack(spacing: 8) {
                        Image(systemName: "laptopcomputer")
                            .foregroundStyle(.secondary)
                        Text(store.t(.iosManageOnMacHint))
                            .font(.system(size: 12.5))
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle(store.t(.settings))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(store.t(.close)) { dismiss() }
                }
            }
        }
    }
}
