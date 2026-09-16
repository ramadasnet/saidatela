import DeviceActivity
import ManagedSettings
import ChapperoneCore

/// DeviceActivity callbacks. Runs in its own process, so every decision is taken from the App Group cache with
/// the shared `Enforcer`; the extension never talks to the network directly (the app syncs on its next wake up).
final class DeviceActivityMonitorExtension: DeviceActivityMonitor {
    private let container = SharedContainer.shared
    private lazy var enforcer = Enforcer(container: container)
    private let log = CoreLog(category: "MonitorExtension")

    // MARK: - Intervals

    /// Day interval or allowed window started, or a protection pause ended: re-evaluate.
    override func intervalDidStart(for activity: DeviceActivityName) {
        super.intervalDidStart(for: activity)
        log.info("Interval started: \(activity.rawValue)")
        // For `chapperone.reactivate` the Enforcer detects the expired pause, clears it and queues the
        // `{active: true, method: "auto"}` report that the app sends on its next sync.
        enforcer.enforce()
    }

    /// Allowed window ended (block everything) or day interval ended (rollover on the next evaluation).
    override func intervalDidEnd(for activity: DeviceActivityName) {
        super.intervalDidEnd(for: activity)
        log.info("Interval ended: \(activity.rawValue)")
        enforcer.enforce()
    }

    // MARK: - Thresholds

    /// A usage threshold was reached: raise the local counter, apply shields and notify.
    override func eventDidReachThreshold(_ event: DeviceActivityEvent.Name, activity: DeviceActivityName) {
        super.eventDidReachThreshold(event, activity: activity)
        log.info("Threshold reached: \(event.rawValue)")
        enforcer.recordThreshold(eventName: event.rawValue)
    }

    // MARK: - Warnings (unused, kept for completeness)

    override func intervalWillStartWarning(for activity: DeviceActivityName) {
        super.intervalWillStartWarning(for: activity)
    }

    override func intervalWillEndWarning(for activity: DeviceActivityName) {
        super.intervalWillEndWarning(for: activity)
    }

    override func eventWillReachThresholdWarning(_ event: DeviceActivityEvent.Name, activity: DeviceActivityName) {
        super.eventWillReachThresholdWarning(event, activity: activity)
    }
}
