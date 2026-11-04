import Foundation
import UserNotifications
import SaidatelaCore

/// Posts and schedules the child notifications. Shared so the DeviceActivityMonitor extension can notify too.
final class LocalNotifier {
    private let center = UNUserNotificationCenter.current()
    private let log = CoreLog(category: "Notifications")

    // MARK: - Immediate

    /// Shows a notification right away.
    func post(_ kind: ChildNotification, body: String? = nil) {
        deliver(identifier: "\(kind.identifier).\(Int(Date().timeIntervalSince1970))", title: kind.title, body: body ?? kind.body)
    }

    /// Tells why the app the shield just closed is blocked, replacing the previous one.
    func postBlocked(_ reason: BlockReason) {
        deliver(identifier: "saidatela.blocked", title: reason.title, body: reason.message)
    }

    private func deliver(identifier: String, title: String, body: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        let request = UNNotificationRequest(identifier: identifier, content: content, trigger: nil)
        center.add(request) { [log] error in
            if let error = error { log.warning("Could not post \(identifier): \(error.localizedDescription)") }
        }
    }

    /// Extra time notification with the amount given.
    func postExtraTime(minutes: Int) {
        post(.extraTime, body: ChildNotification.extraTimeBody(minutes: minutes))
    }

    // MARK: - Scheduled

    /// Replaces the time based window end notifications with the given ones.
    func scheduleWindowAlerts(_ alerts: [ScheduledNotification]) {
        center.removePendingNotificationRequests(withIdentifiers: [ChildNotification.windowEndsIn15.identifier, ChildNotification.windowEndsIn5.identifier])
        for alert in alerts {
            let content = UNMutableNotificationContent()
            content.title = alert.kind.title
            content.body = alert.kind.body
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, alert.fireAt.timeIntervalSinceNow), repeats: false)
            let request = UNNotificationRequest(identifier: alert.kind.identifier, content: content, trigger: trigger)
            center.add(request) { [log] error in
                if let error = error { log.warning("Could not schedule \(alert.kind.rawValue): \(error.localizedDescription)") }
            }
        }
    }

    /// Cancels every pending and delivered Saidatela notification (unlink).
    func cancelAll() {
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }
}
