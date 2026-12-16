import SwiftUI
import UIKit
import UserNotifications
import AgyBotCore

@main
struct AgyBotIOSApp: App {
    @Environment(\.scenePhase) private var scenePhase

    @State private var store = AppStore()
    @State private var speech = IOSSpeechManager()
    @State private var imageCache = IOSImageCache()
    @State private var notifications = IOSNotificationManager()
    @State private var backgroundGraceTask: UIBackgroundTaskIdentifier = .invalid
    @State private var backgroundSuspendWork: Task<Void, Never>?

    var body: some Scene {
        WindowGroup {
            RootDrawerShellView(
                store: store,
                speech: speech,
                imageCache: imageCache
            )
            .preferredColorScheme(store.appearance.preferredColorScheme)
            .task {
                let storeRef = store
                let notifRef = notifications
                notifRef.onSelectThread = { [weak storeRef] threadId in
                    storeRef?.selectThread(threadId)
                }
                storeRef.onAlertNeeded = { [weak notifRef] event in
                    notifRef?.postAlert(event)
                }
                await store.start()
                if !store.profiles.isEmpty {
                    await notifications.requestAuthorizationIfNeeded()
                }
            }
            .onOpenURL { url in
                store.handleIncomingURL(url)
            }
            .onChange(of: store.profiles.count) { _, newCount in
                if newCount > 0 {
                    Task { await notifications.requestAuthorizationIfNeeded() }
                }
            }
            .onChange(of: scenePhase) { _, newPhase in
                switch newPhase {
                case .active:
                    store.isWindowFocused = true
                    endGraceBackgroundTask()
                    UNUserNotificationCenter.current().setBadgeCount(0) { _ in }
                    Task { await store.resumeFromBackground() }
                case .inactive:
                    store.isWindowFocused = false
                case .background:
                    store.isWindowFocused = false
                    beginGraceBackgroundWindow()
                @unknown default:
                    break
                }
            }
        }
    }

    @MainActor
    private func beginGraceBackgroundWindow() {
        endGraceBackgroundTask()
        backgroundGraceTask = UIApplication.shared.beginBackgroundTask(withName: "AgyBotGraceSync") {
            Task { @MainActor in
                store.suspendForBackground()
                endGraceBackgroundTask()
            }
        }
        guard backgroundGraceTask != .invalid else {
            store.suspendForBackground()
            return
        }
        backgroundSuspendWork = Task { @MainActor in
            try? await Task.sleep(for: .seconds(22))
            guard !Task.isCancelled else { return }
            store.suspendForBackground()
            endGraceBackgroundTask()
        }
    }

    @MainActor
    private func endGraceBackgroundTask() {
        backgroundSuspendWork?.cancel()
        backgroundSuspendWork = nil
        if backgroundGraceTask != .invalid {
            UIApplication.shared.endBackgroundTask(backgroundGraceTask)
            backgroundGraceTask = .invalid
        }
    }
}
