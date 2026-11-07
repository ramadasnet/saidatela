import AppKit
import SwiftUI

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
final class AppDelegate: NSObject, NSApplicationDelegate {
    let model = AppModel()
    private var systemShutdown = false

    func applicationDidFinishLaunching(_ notification: Notification) {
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

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }
}
