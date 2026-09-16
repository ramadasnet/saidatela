import Foundation
import ChapperoneCore

extension Notification.Name {
    /// Posted (on any thread) whenever the cached state, ledger or protection changed and the UI should refresh.
    static let chapperoneDidUpdate = Notification.Name("net.ramadasnet.chapperone.didUpdate")
    /// Posted when the device was unlinked (401) and the app must return to pairing.
    static let chapperoneDidUnlink = Notification.Name("net.ramadasnet.chapperone.didUnlink")
}

/// Builds and owns every app side service with their dependencies wired once.
@MainActor
final class AppServices {
    let container: SharedContainer
    let enforcer: Enforcer
    let screenTime: ScreenTimeAuthorization
    let scheduler: ActivityScheduler
    let network: NetworkMonitor
    let location: LocationService
    let nextDns: NextDnsService
    let pin: PinService
    let push: PushService
    let sync: SyncService
    let protection: ProtectionService
    let backgroundRefresh: BackgroundRefreshService
    let usage: UsageTracker

    // MARK: - Init

    init(container: SharedContainer = .shared) {
        self.container = container
        enforcer = Enforcer(container: container)
        screenTime = ScreenTimeAuthorization()
        scheduler = ActivityScheduler(container: container)
        network = NetworkMonitor(container: container)
        location = LocationService(settings: container.settings)
        nextDns = NextDnsService(container: container)
        pin = PinService(keychain: container.keychain)
        push = PushService(container: container)
        sync = SyncService(container: container, enforcer: enforcer, scheduler: scheduler, screenTime: screenTime, network: network, location: location, nextDns: nextDns, pin: pin)
        protection = ProtectionService(container: container, enforcer: enforcer, scheduler: scheduler, sync: sync)
        backgroundRefresh = BackgroundRefreshService(settings: container.settings, sync: sync)
        usage = UsageTracker(enforcer: enforcer, sync: sync, interval: container.settings.heartbeatActiveInterval)
        push.onToken = { [sync] token in
            Task { await sync.registerPushToken(token) }
        }
    }
}
