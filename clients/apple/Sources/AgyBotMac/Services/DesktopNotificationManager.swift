import Foundation
import AppKit
import UserNotifications
import AgyBotCore

/// Safe macOS notification & Dock badge manager (automatically degrades cleanly when launched outside .app bundle).
@MainActor
final class DesktopNotificationManager: NSObject, UNUserNotificationCenterDelegate {
    static let shared = DesktopNotificationManager()

    var onSelectThread: ((String) -> Void)?
    private var centerAvailable: Bool = false

    private override init() {
        super.init()
        // UNUserNotificationCenter crashes if accessed without a valid .app bundle (e.g. raw `swift run`)
        let isAppBundle = Bundle.main.bundleURL.pathExtension.lowercased() == "app"
            && Bundle.main.bundleIdentifier != nil
        self.centerAvailable = isAppBundle
        if isAppBundle {
            let center = UNUserNotificationCenter.current()
            center.delegate = self
            center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
        }
    }

    func post(_ alert: DesktopAlertEvent, sound: Bool) {
        guard centerAvailable else {
            if sound { NSSound.beep() }
            return
        }
        let content = UNMutableNotificationContent()
        content.title = alert.title
        content.body = alert.body.isEmpty ? "New reply" : alert.body
        content.userInfo = ["threadId": alert.threadId]
        if sound {
            content.sound = .default
        }
        let req = UNNotificationRequest(identifier: "agy_\(alert.id)", content: content, trigger: nil)
        UNUserNotificationCenter.current().add(req) { _ in }
    }

    func updateDockBadge(count: Int) {
        NSApp.dockTile.badgeLabel = count > 0 ? (count > 99 ? "99+" : "\(count)") : nil
        NSApp.dockTile.display()
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        return [.banner, .sound]
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse
    ) async {
        let tid = response.notification.request.content.userInfo["threadId"] as? String
        await MainActor.run {
            NSApp.activate(ignoringOtherApps: true)
            if let tid {
                self.onSelectThread?(tid)
            }
        }
    }
}
