import Foundation
import SaidatelaCore
import ServiceManagement

/// Registers the login item (the agent starts with every session) and the root guard daemon that relaunches the
/// agent when it is quit or killed. macOS asks an administrator to approve the daemon once in System Settings >
/// General > Login Items; standard accounts cannot turn it off afterwards.
final class BackgroundGuard {
    private let daemon = SMAppService.daemon(plistName: "net.ramadasnet.saidatela.guard.plist")
    private let log = CoreLog(category: "Guard")

    /// Registers both services (idempotent). Registration of a daemon needs approval, which is reported as missing.
    func register() {
        for service in [SMAppService.mainApp, daemon] where service.status != .enabled {
            do {
                try service.register()
            } catch {
                log.warning("Could not register a background service: \(error.localizedDescription)")
            }
        }
    }

    /// Whether the guard daemon is approved and running.
    var isEnabled: Bool {
        return daemon.status == .enabled
    }

    /// Opens System Settings > General > Login Items so a guardian can approve the daemon.
    func openSettings() {
        SMAppService.openSystemSettingsLoginItems()
    }

    /// Removes both services (unlink).
    func unregister() {
        for service in [daemon, SMAppService.mainApp] where service.status == .enabled {
            do {
                try service.unregister()
            } catch {
                log.warning("Could not unregister a background service: \(error.localizedDescription)")
            }
        }
    }
}
