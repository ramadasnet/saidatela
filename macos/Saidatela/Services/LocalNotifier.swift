import Foundation
import SaidatelaCore
import UserNotifications

/// Posts and schedules the child notifications.
final class LocalNotifier {
    private let center = UNUserNotificationCenter.current()
    private let log = CoreLog(category: "Notifications")

    /// Asks for alert and sound permission (shown once by macOS).
    func requestAuthorization() async -> Bool {
        do {
            return try await center.requestAuthorization(options: [.alert, .sound, .badge])
        } catch {
            log.warning("Notification permission failed: \(error.localizedDescription)")
            return false
        }
    }

    /// Whether notifications can be shown.
    func isAuthorized() async -> Bool {
        let status = await center.notificationSettings().authorizationStatus
        return status == .authorized || status == .provisional
    }

    /// Shows a notification right away.
    func post(_ kind: ChildNotification, body: String? = nil) {
        deliver(identifier: "\(kind.identifier).\(Int(Date().timeIntervalSince1970))", title: kind.title, body: body ?? kind.body)
    }

    /// Tells why the app that was just closed is blocked, replacing the previous one.
    func postBlocked(_ reason: MacBlockReason, appName: String) {
        deliver(identifier: "saidatela.blocked", title: reason.title, body: String(localized: "\(appName) was closed. \(reason.message)"))
    }

    /// Extra time notification with the amount given.
    func postExtraTime(minutes: Int) {
        post(.extraTime, body: ChildNotification.extraTimeBody(minutes: minutes))
    }

    /// Replaces the time based window end notifications with the given ones.
    func scheduleWindowAlerts(_ alerts: [ScheduledNotification]) {
        center.removePendingNotificationRequests(withIdentifiers: [ChildNotification.windowEndsIn15.identifier, ChildNotification.windowEndsIn5.identifier])
        for alert in alerts {
            let content = UNMutableNotificationContent()
            content.title = alert.kind.title
            content.body = alert.kind.body
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, alert.fireAt.timeIntervalSinceNow), repeats: false)
            center.add(UNNotificationRequest(identifier: alert.kind.identifier, content: content, trigger: trigger)) { [log] error in
                if let error = error { log.warning("Could not schedule \(alert.kind.rawValue): \(error.localizedDescription)") }
            }
        }
    }

    /// Cancels every pending and delivered Saidatela notification (unlink).
    func cancelAll() {
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }

    private func deliver(identifier: String, title: String, body: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        center.add(UNNotificationRequest(identifier: identifier, content: content, trigger: nil)) { [log] error in
            if let error = error { log.warning("Could not post \(identifier): \(error.localizedDescription)") }
        }
    }
}
