import SwiftUI
import AppKit
import AgyBotCore

private var isDevPreviewBundle: Bool {
    Bundle.main.bundleIdentifier?.hasSuffix(".dev") == true
}

@MainActor
final class AgyBotAppDelegate: NSObject, NSApplicationDelegate {
    var store: AppStore?
    var openMainWindowAction: (() -> Void)?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        // Dev preview exits when its window closes; stable host stays resident in Menu Bar
        return isDevPreviewBundle
    }

    func applicationWillTerminate(_ notification: Notification) {
        if !isDevPreviewBundle {
            ManagedSidecarManager.shared.stop()
        }
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        store?.isWindowFocused = true
        if let store, let activeId = store.selectedThreadId, let ent = store.entity(for: activeId), ent.unread > 0 {
            Task { await store.markThreadRead(activeId) }
        }
    }

    func applicationDidResignActive(_ notification: Notification) {
        store?.isWindowFocused = false
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls where url.scheme?.lowercased() == "agybot" {
            store?.handleIncomingURL(url)
            summonMainWindow()
        }
    }

    func summonMainWindow() {
        NSApp.activate(ignoringOtherApps: true)
        if let win = NSApp.windows.first(where: { $0.identifier?.rawValue == "main" || $0.canBecomeMain }) {
            win.makeKeyAndOrderFront(nil)
            win.deminiaturize(nil)
        } else {
            openMainWindowAction?()
        }
    }
}

@main
struct AgyBotMacApp: App {
    @NSApplicationDelegateAdaptor(AgyBotAppDelegate.self) private var appDelegate
    @State private var store = AppStore()
    @Environment(\.openWindow) private var openWindow

    var body: some Scene {
        Window(isDevPreviewBundle ? "Agy Bot Dev" : "Agy Bot", id: "main") {
            MainSplitView(store: store)
                .preferredColorScheme(store.appearance.preferredColorScheme)
                .frame(minWidth: 820, minHeight: 560)
                .task {
                    wirePlatformHooks()
                    await store.start()
                }
                .onOpenURL { url in
                    store.handleIncomingURL(url)
                    appDelegate.summonMainWindow()
                }
        }
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1120, height: 740)
        .commands {
            CommandGroup(after: .newItem) {
                Button(store.t(.newBotOrGroup)) {
                    store.showCreateSheet = true
                }
                .keyboardShortcut("n", modifiers: [.command])

                Button(store.t(.addServer)) {
                    store.showOnboardingSheet = true
                }
                .keyboardShortcut("k", modifiers: [.command, .shift])
            }
            CommandGroup(after: .sidebar) {
                Button(store.t(.inspector)) {
                    store.showInspector.toggle()
                }
                .keyboardShortcut("i", modifiers: [.command, .option])

                Divider()

                Button("\(store.t(.fontSizeLabel)) +") {
                    store.increaseFontSize()
                }
                .keyboardShortcut("+", modifiers: [.command])

                Button("\(store.t(.fontSizeLabel)) -") {
                    store.decreaseFontSize()
                }
                .keyboardShortcut("-", modifiers: [.command])

                Button("\(store.t(.fontSizeLabel)): \(store.t(.fontSizeStandard))") {
                    store.resetFontSize()
                }
                .keyboardShortcut("0", modifiers: [.command])
            }
        }

        MenuBarExtra {
            MenuBarContentView(store: store, summonWindow: {
                appDelegate.summonMainWindow()
            })
        } label: {
            MenuBarStatusLabel(
                unread: store.totalUnreadCount,
                running: store.activeRunCount,
                isDev: isDevPreviewBundle
            )
        }

        Settings {
            SettingsView(store: store)
                .preferredColorScheme(store.appearance.preferredColorScheme)
                .frame(width: 650, height: 560)
        }
    }

    private func wirePlatformHooks() {
        appDelegate.store = store
        appDelegate.openMainWindowAction = { [openWindow] in
            openWindow(id: "main")
        }
        DesktopNotificationManager.shared.onSelectThread = { threadId in
            store.selectThread(threadId)
            appDelegate.summonMainWindow()
        }
        store.onAlertNeeded = { alert in
            DesktopNotificationManager.shared.post(alert, sound: store.notificationSoundEnabled)
        }
        store.onUnreadChanged = { count in
            DesktopNotificationManager.shared.updateDockBadge(count: count)
        }
        if !isDevPreviewBundle {
            store.onHotkeyChanged = { preset in
                GlobalHotkeyManager.shared.configure(preset: preset) {
                    appDelegate.summonMainWindow()
                }
            }
            store.onEnsureManagedSidecar = {
                await ManagedSidecarManager.shared.ensureStarted(preferredPort: 8790)
            }
            store.onStartBuiltInSidecarOnPort = { port in
                await ManagedSidecarManager.shared.ensureStarted(preferredPort: port)
            }
            store.onIsManagedSidecarRunning = {
                ManagedSidecarManager.shared.isRunning
            }
            store.onRestartManagedSidecar = {
                await ManagedSidecarManager.shared.restart()
            }
            GlobalHotkeyManager.shared.configure(preset: store.hotkeyPreset) {
                appDelegate.summonMainWindow()
            }
        }
    }
}

private struct MenuBarStatusLabel: View {
    let unread: Int
    let running: Int
    let isDev: Bool

    var body: some View {
        HStack(spacing: 4) {
            Image(nsImage: Self.menuBarMark(running: running > 0))
            if isDev {
                Text("DEV")
                    .font(.system(size: 8.5, weight: .bold))
            }
            if unread > 0 {
                Text(unread > 99 ? "99+" : "\(unread)")
                    .font(.caption2.monospacedDigit())
            }
        }
    }

    private static let idleMark: NSImage = renderBrandTemplate(running: false)
    private static let runningMark: NSImage = renderBrandTemplate(running: true)

    private static func menuBarMark(running: Bool) -> NSImage {
        running ? runningMark : idleMark
    }

    /// Monochrome template icon of the Agy Bot floating "A" prism + orbital node for macOS Menu Bar.
    private static func renderBrandTemplate(running: Bool) -> NSImage {
        let size = NSSize(width: 18, height: 18)
        let img = NSImage(size: size, flipped: true) { _ in
            NSColor.black.setFill()

            // Floating "A" prism chevron
            let prism = NSBezierPath()
            prism.move(to: NSPoint(x: 9.0, y: 2.0))
            prism.line(to: NSPoint(x: 2.4, y: 15.6))
            prism.line(to: NSPoint(x: 5.7, y: 15.6))
            prism.line(to: NSPoint(x: 9.0, y: 8.6))
            prism.line(to: NSPoint(x: 12.3, y: 15.6))
            prism.line(to: NSPoint(x: 15.6, y: 15.6))
            prism.close()
            prism.fill()

            // Suspended antigravity diamond core
            let diamond = NSBezierPath()
            diamond.move(to: NSPoint(x: 9.0, y: 11.2))
            diamond.line(to: NSPoint(x: 10.7, y: 13.4))
            diamond.line(to: NSPoint(x: 9.0, y: 15.6))
            diamond.line(to: NSPoint(x: 7.3, y: 13.4))
            diamond.close()
            diamond.fill()

            // Primary agent orbital node (upper-right)
            NSBezierPath(ovalIn: NSRect(x: 13.5, y: 3.4, width: 3.2, height: 3.2)).fill()

            // Secondary orbital node lights up when an agent run is active
            if running {
                NSBezierPath(ovalIn: NSRect(x: 1.4, y: 8.6, width: 2.6, height: 2.6)).fill()
            }
            return true
        }
        img.isTemplate = true
        return img
    }
}

private struct MenuBarContentView: View {
    @Bindable var store: AppStore
    let summonWindow: () -> Void
    @Environment(\.openSettings) private var openSettings

    var body: some View {
        Button(store.t(.menuOpenChief)) {
            summonWindow()
        }

        if store.activeRunCount > 0 {
            Text(store.t(.menuRunningCount, vars: ["n": "\(store.activeRunCount)"]))
        }
        if store.totalUnreadCount > 0 {
            Text(store.t(.menuUnreadCount, vars: ["n": "\(store.totalUnreadCount)"]))
        }

        Divider()

        // Quick thread jumps
        ForEach(store.entities.prefix(6)) { entity in
            Button {
                store.selectThread(entity.id)
                summonWindow()
            } label: {
                if entity.unread > 0 {
                    Text("\(entity.name) (\(entity.unread))")
                } else {
                    Text(entity.name)
                }
            }
        }

        if !store.profiles.isEmpty {
            Divider()
            Menu(store.t(.switchServer)) {
                ForEach(store.profiles) { profile in
                    Button {
                        Task { await store.connect(to: profile) }
                        summonWindow()
                    } label: {
                        if profile.id == store.activeProfileId {
                            Text("✓ \(profile.name)")
                        } else {
                            Text(profile.name)
                        }
                    }
                }
                Divider()
                Button(store.t(.addServer)) {
                    store.showOnboardingSheet = true
                    summonWindow()
                }
            }
        }

        Divider()

        Text("\(store.t(.appName)) \(AppBuildInfo.displayVersion(fallbackServerVersion: store.serverHealth?.version))")

        Button("\(store.t(.settings))...") {
            NSApp.activate(ignoringOtherApps: true)
            openSettings()
        }
        .keyboardShortcut(",")

        Button(store.t(.menuQuit)) {
            NSApp.terminate(nil)
        }
        .keyboardShortcut("q")
    }
}
