import DeviceActivity
import ManagedSettings
import SaidatelaCore

/// DeviceActivity callbacks. Runs in its own process, so every decision is taken from the App Group cache with
/// the shared `Enforcer`. Every callback re-resolves the day's plan from the cached state + family clock
/// (`refreshPlan`), so shields, usage thresholds and the 15 / 5 minute warnings stay correct across an offline
/// midnight rollover instead of keeping yesterday's plan. Usage threshold crossings are reported to the server
/// from here (`SyncBridge`) because the app itself may not wake up for hours.
final class DeviceActivityMonitorExtension: DeviceActivityMonitor {
    private let container = SharedContainer.shared
    private lazy var scheduler = ActivityScheduler(container: container, runsInMonitorExtension: true)
    private lazy var sync = SyncBridge(container: container)
    private lazy var enforcer: Enforcer = {
        let enforcer = Enforcer(container: container, scheduler: scheduler)
        enforcer.onUsageCrossed = { [weak self] in
            guard let self = self else { return }
            Task { await self.sync.heartbeat(reason: "usage-threshold") }
        }
        // A heartbeat answer can grant extra time or change the config: re-resolve the plan at once so
        // the old shields do not linger until the next DeviceActivity callback.
        sync.onAdopted = { [weak self] in
            self?.enforcer.refreshPlan()
        }
        return enforcer
    }()
    private let log = CoreLog(category: "MonitorExtension")

    // MARK: - Intervals

    /// Day interval (midnight rollover), allowed window start, a manual block lifted (`saidatela.forceBlockEnd`)
    /// or a protection pause ended (for
    /// `saidatela.reactivate` the Enforcer detects the expired pause, clears it and queues the
    /// `{active: true, method: "auto"}` report the app sends on its next sync): re-resolve the plan offline.
    override func intervalDidStart(for activity: DeviceActivityName) {
        super.intervalDidStart(for: activity)
        log.info("Interval started: \(activity.rawValue)")
        enforcer.refreshPlan()
    }

    /// Allowed window ended (block everything) or day interval ended: re-evaluate from the cached state.
    override func intervalDidEnd(for activity: DeviceActivityName) {
        super.intervalDidEnd(for: activity)
        log.info("Interval ended: \(activity.rawValue)")
        enforcer.refreshPlan()
    }

    // MARK: - Thresholds

    /// A usage threshold was reached: raise the local counter, apply shields and sync the shared budget.
    override func eventDidReachThreshold(_ event: DeviceActivityEvent.Name, activity: DeviceActivityName) {
        super.eventDidReachThreshold(event, activity: activity)
        log.info("Threshold reached: \(event.rawValue)")
        enforcer.recordThreshold(eventName: event.rawValue)
    }

    // MARK: - Warnings

    /// The interval is about to start: refresh the plan so it is current the moment the interval lands.
    override func intervalWillStartWarning(for activity: DeviceActivityName) {
        super.intervalWillStartWarning(for: activity)
        log.info("Interval starting soon: \(activity.rawValue)")
        enforcer.refreshPlan()
    }

    /// The interval is about to end: the window lock warning is the child's last chance notice before the
    /// allowed hours run out, and the plan is refreshed so the next interval starts on a current one.
    override func intervalWillEndWarning(for activity: DeviceActivityName) {
        super.intervalWillEndWarning(for: activity)
        log.info("Interval ending soon: \(activity.rawValue)")
        if activity.rawValue == ActivityNames.window {
            enforcer.postWindowEndWarning()
        }
        enforcer.refreshPlan()
    }

    /// A threshold is about to be reached: warn the child that 15 / 5 minutes of allowance are left
    /// (once each per family day, like the scheduled notifications).
    override func eventWillReachThresholdWarning(_ event: DeviceActivityEvent.Name, activity: DeviceActivityName) {
        super.eventWillReachThresholdWarning(event, activity: activity)
        log.info("Threshold approaching: \(event.rawValue)")
        enforcer.postThresholdWarning(eventName: event.rawValue)
    }
}
