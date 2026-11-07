import AppKit
import SwiftUI
import UserNotifications

@main
struct SaidatelaApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate

    var body: some Scene {
        Window("Saidatela", id: "main") {
            RootView()
                .environmentObject(delegate.model)
                .frame(minWidth: 520, minHeight: 640)
        }
        .windowStyle(.hiddenTitleBar)
        .windowResizability(.contentSize)

        MenuBarExtra {
            MenuBarView()
                .environmentObject(delegate.model)
        } label: {
            Image(systemName: "hourglass")
        }
        .menuBarExtraStyle(.window)
    }
}

/// Lifecycle: starts enforcement, handles pairing links and refuses to quit while the child is protected.
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    let model = AppModel()
    private var systemShutdown = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        UNUserNotificationCenter.current().delegate = self
        model.start()
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.willPowerOffNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.systemShutdown = true }
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        urls.forEach(model.handle(url:))
    }

    /// Logging out and shutting down always work; otherwise only a guardian (or an unpaired Mac) can quit.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if systemShutdown || !model.isPaired || model.isAdministrator || model.protection.isGuardianUnlocked { return .terminateNow }
        return .terminateCancel
    }

    /// Time warnings also show while a Saidatela window is in front.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        return [.banner, .sound]
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }
}
