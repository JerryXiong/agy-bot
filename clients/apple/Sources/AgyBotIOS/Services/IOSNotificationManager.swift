import Foundation
@preconcurrency import UserNotifications
import AgyBotCore

/// Local iOS notification manager for background grace alerts & tap-to-open thread routing.
@MainActor
final class IOSNotificationManager: NSObject, UNUserNotificationCenterDelegate {
    var onSelectThread: ((String) -> Void)?
    private var hasRequestedAuth = false

    override init() {
        super.init()
        UNUserNotificationCenter.current().delegate = self
    }

    func requestAuthorizationIfNeeded() async {
        guard !hasRequestedAuth else { return }
        hasRequestedAuth = true
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        guard settings.authorizationStatus == .notDetermined else { return }
        _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
    }

    func postAlert(_ event: DesktopAlertEvent) {
        let content = UNMutableNotificationContent()
        content.title = event.title
        content.body = event.body
        content.sound = .default
        content.threadIdentifier = event.threadId
        content.userInfo = ["threadId": event.threadId]
        if event.isPermission {
            content.interruptionLevel = .timeSensitive
        }

        let request = UNNotificationRequest(
            identifier: event.id,
            content: content,
            trigger: nil
        )
        UNUserNotificationCenter.current().add(request) { _ in }
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .sound])
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let threadId = response.notification.request.content.userInfo["threadId"] as? String
        if let threadId, !threadId.isEmpty {
            Task { @MainActor [weak self] in
                self?.onSelectThread?(threadId)
            }
        }
        completionHandler()
    }
}
