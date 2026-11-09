import UIKit
import UserNotifications
import SaidatelaCore

/// UIKit delegate: Firebase / APNs registration, remote notification handling and background task registration.
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    private let log = CoreLog(category: "AppDelegate")

    // MARK: - Launch

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        // Background refresh must be registered before the launch finishes.
        AppModel.shared.services.backgroundRefresh.register()
        if launchOptions?[.location] != nil {
            AppModel.shared.services.location.handleLocationLaunch()
        }

        UNUserNotificationCenter.current().delegate = self
        AppModel.shared.services.push.configure()
        application.registerForRemoteNotifications()

        AppModel.shared.start()
        return true
    }

    // MARK: - APNs

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        AppModel.shared.services.push.didRegisterForRemoteNotifications(deviceToken: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        log.warning("APNs registration failed: \(error.localizedDescription)")
    }

    /// FCM data messages (`{"type": "sync"|"locate"|"extra_time"|"reactivate"}`) are delivery hints: always sync.
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any], fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        let type = userInfo["type"] as? String ?? "sync"
        log.info("Remote notification received: \(type)")
        Task {
            await AppModel.shared.services.sync.sync(reason: "push:\(type)")
            completionHandler(.newData)
        }
    }

    // MARK: - UNUserNotificationCenterDelegate

    /// Show child notifications as banners even while the app is in the foreground.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound, .list])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        Task {
            await AppModel.shared.services.sync.sync(reason: "notification-tap")
            completionHandler()
        }
    }
}
