import Foundation
import SaidatelaCore

extension Notification.Name {
    /// Posted (on any thread) whenever the cached state, ledger or protection changed and the UI should refresh.
    static let saidatelaDidUpdate = Notification.Name("net.ramadasnet.saidatela.didUpdate")
    /// Posted when the device was unlinked (401) and the app must return to pairing.
    static let saidatelaDidUnlink = Notification.Name("net.ramadasnet.saidatela.didUnlink")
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
    let push: PushService
    let sync: SyncService
    let protection: ProtectionService
    let backgroundRefresh: BackgroundRefreshService
    let usage: UsageTracker

    // MARK: - Init

    init(container: SharedContainer = .shared) {
        self.container = container
        scheduler = ActivityScheduler(container: container)
        enforcer = Enforcer(container: container, scheduler: scheduler)
        screenTime = ScreenTimeAuthorization()
        network = NetworkMonitor(container: container)
        var trackingCalendar = LocationSchedule.TrackingCalendar()
        location = LocationService(
            settings: container.settings,
            autoTrackingAllowed: { [weak container] in
                guard let container = container, container.isPaired else { return false }
                return container.store.deviceState?.config.autoLocation == true
            },
            enforcementTrackingPlan: { [weak container] now in
                guard let container = container, container.isPaired, let state = container.store.deviceState,
                      state.restricted, !state.config.privacyMode, !state.config.locationSchedules.isEmpty else { return nil }
                let protection = ProtectionResolver.resolve(server: state.protection, local: container.store.localProtection, now: now)
                guard protection.active else { return (false, false, protection.reactivateAt) }
                let clock = FamilyClock(identifier: state.timezone)
                let window = trackingCalendar.state(for: state.config.locationSchedules, at: now, clock: clock, leadIn: 60)
                return (true, window.active, window.nextCheck)
            },
            locationSchedules: { [weak container] in
                container?.store.deviceState?.config.locationSchedules ?? []
            }
        )
        nextDns = NextDnsService(container: container)
        push = PushService(container: container)
        sync = SyncService(container: container, enforcer: enforcer, scheduler: scheduler, screenTime: screenTime, network: network, location: location, nextDns: nextDns)
        location.onAutomaticLocation = { [weak sync] fix in
            Task { @MainActor in
                await sync?.sendAutomaticLocation(fix)
            }
        }
        protection = ProtectionService(container: container, enforcer: enforcer, scheduler: scheduler, sync: sync, location: location)
        backgroundRefresh = BackgroundRefreshService(settings: container.settings, sync: sync)
        usage = UsageTracker(enforcer: enforcer, sync: sync, interval: container.settings.heartbeatActiveInterval)
        location.onEnforcementLocation = { [weak container, weak enforcer] fix in
            guard let container, container.store.enforcementLocation != fix else { return }
            let previous = container.store.enforcementLocation
            if let previous, let fix, fix.at < previous.at { return }
            container.store.enforcementLocation = fix
            guard let state = container.store.deviceState else { return }
            let now = Date()
            let clock = container.familyClock
            if state.config.locationSchedules.contains(where: { $0.isActive(at: now, clock: clock) }) {
                enforcer?.refreshPlan(now: now)
            }
        }
        // Usage thresholds only fire where they were registered: whenever they cross here too, push the
        // fresh usage to the server right away so the shared budget stays current.
        enforcer.onUsageCrossed = { [sync] in
            Task { await sync.sync(reason: "usage-crossed") }
        }
        push.onToken = { [sync] token in
            Task { await sync.registerPushToken(token) }
        }
    }
}
