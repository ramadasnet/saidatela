import Foundation
import UserNotifications
import ChapperoneCore
#if canImport(FirebaseCore) && canImport(FirebaseMessaging)
import FirebaseCore
import FirebaseMessaging
#endif

/// Firebase Cloud Messaging integration. Firebase is only configured when `GoogleService-Info.plist` is bundled,
/// otherwise the app runs without push (state is still refreshed by heartbeats and background refresh).
final class PushService: NSObject {
    private let container: SharedContainer
    private let log = CoreLog(category: "Push")
    private(set) var isConfigured = false

    /// Called with every new FCM registration token.
    var onToken: ((String) -> Void)?

    // MARK: - Init

    init(container: SharedContainer) {
        self.container = container
        super.init()
    }

    // MARK: - Setup

    /// Configures Firebase when the plist exists.
    func configure() {
        #if canImport(FirebaseCore) && canImport(FirebaseMessaging)
        guard Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil else {
            log.warning("GoogleService-Info.plist missing: push notifications disabled")
            return
        }
        FirebaseApp.configure()
        Messaging.messaging().delegate = self
        isConfigured = true
        log.info("Firebase configured")
        #else
        log.warning("FirebaseMessaging not linked: push notifications disabled")
        #endif
    }

    /// Forwards the APNs token to FCM.
    func didRegisterForRemoteNotifications(deviceToken: Data) {
        #if canImport(FirebaseCore) && canImport(FirebaseMessaging)
        guard isConfigured else { return }
        Messaging.messaging().apnsToken = deviceToken
        #endif
    }

    /// Asks the user for notification permission (alerts, sounds, badges).
    @discardableResult
    func requestNotificationPermission() async -> Bool {
        do {
            let granted = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
            log.info("Notification permission granted: \(granted)")
            return granted
        } catch {
            log.warning("Notification permission failed: \(error.localizedDescription)")
            return false
        }
    }

    /// Current notification authorization status.
    func notificationStatus() async -> UNAuthorizationStatus {
        return await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    }

    /// Last known FCM token.
    var currentToken: String? {
        return container.store.pushToken
    }
}

#if canImport(FirebaseCore) && canImport(FirebaseMessaging)
extension PushService: MessagingDelegate {
    /// New or refreshed FCM token: remember it and let the sync service register it.
    func messaging(_ messaging: Messaging, didReceiveRegistrationToken fcmToken: String?) {
        guard let token = fcmToken, !token.isEmpty else { return }
        container.store.pushToken = token
        onToken?(token)
    }
}
#endif
