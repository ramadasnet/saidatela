import Foundation
import SaidatelaCore

/// Runs the policy engine against the cached state and applies the result: shields, usage ledger rollover,
/// expired protection pauses and allowance notifications. Used by the app and by the monitor extension so
/// enforcement is identical whoever triggers it (foreground, background refresh, DeviceActivity callback).
/// `refreshPlan` additionally re-resolves the DeviceActivity thresholds and the window end notifications for
/// the current family day, so nothing goes stale after an offline midnight rollover.
final class Enforcer {
    private let container: SharedContainer
    /// Registers the DeviceActivity activities (nil in targets that only enforce shields).
    private let scheduler: ActivityScheduler?
    /// Window end notifications currently scheduled, so they are only rewritten when they change.
    private var scheduledWindowAlerts: [ScheduledNotification]?
    private let log = CoreLog(category: "Enforcer")

    /// Called when local usage crossed a budget threshold: the owner wires it to a sync so the cross-device
    /// budget stays fresh even when only the monitor extension observed the usage.
    var onUsageCrossed: (() -> Void)?

    // MARK: - Init

    init(container: SharedContainer = .shared, scheduler: ActivityScheduler? = nil) {
        self.container = container
        self.scheduler = scheduler
    }

    // MARK: - Enforce

    /// Evaluates and applies the current policy. Returns nil (and clears every shield) when no state is cached.
    @discardableResult
    func enforce(now: Date = Date()) -> PolicyDecision? {
        let store = container.store
        guard container.isPaired, let state = store.deviceState else {
            container.shields.clearAll()
            return nil
        }

        let clock = FamilyClock(identifier: state.timezone)
        let ledger = store.usageLedger ?? UsageLedger(date: clock.localDate(now))
        let input = PolicyInput(state: state, usage: ledger, localProtection: store.localProtection, now: now, locationFix: store.enforcementLocation)
        let decision = PolicyEngine.evaluate(input)

        // Persist the rolled over ledger so every process shares the same day counter.
        if decision.usage != ledger {
            store.usageLedger = decision.usage
        }

        // A local pause timer expired: protection is back, tell the server (queued when offline).
        if decision.protection.expiredOverride {
            store.localProtection = nil
            do {
                try store.enqueue(protectionReport: ProtectionRequest(active: true, method: "auto"))
            } catch {
                log.warning("Could not queue the protection report: \(error.localizedDescription)")
            }
            log.info("Local protection pause expired, protection re-enabled")
        }

        container.shields.apply(decision.plan)

        // Allowance notifications (< 15 min, < 5 min), once per family day.
        let flags = store.notificationFlags ?? NotificationFlags(date: decision.date)
        let alerts = NotificationPlanner.allowanceAlerts(decision: decision, flags: flags)
        if alerts.flags != flags {
            store.notificationFlags = alerts.flags
        }
        for kind in alerts.fire {
            container.notifier.post(kind)
        }

        return decision
    }

    /// Re-resolves the whole day plan from the cached state and family clock: shields (via `enforce`), the
    /// DeviceActivity thresholds and the window end notifications. Called on app wake, sync, interval
    /// start and end, interval warnings and reactivation, including offline at the day boundary.
    /// A usage-threshold callback does not come through here: `recordThreshold` raises the counted ledger
    /// and re-enforces, and those absolute thresholds stay where they were.
    @discardableResult
    func refreshPlan(now: Date = Date()) -> PolicyDecision? {
        guard let decision = enforce(now: now) else { return nil }
        scheduler?.update(with: decision)
        scheduler?.updateLocationBoundaries(now: now, protectionActive: decision.protection.active)
        let alerts = NotificationPlanner.windowAlerts(decision: decision, clock: container.familyClock, now: now)
        if alerts != scheduledWindowAlerts {
            scheduledWindowAlerts = alerts
            container.notifier.scheduleWindowAlerts(alerts)
        }
        return decision
    }

    // MARK: - Usage

    /// Records usage counted by a DeviceActivity threshold and re-enforces. Threshold values live in the
    /// counted domain (the apps DeviceActivity watches), while the ledger also carries the app's own
    /// foreground time which is added back before raising the total.
    @discardableResult
    func recordThreshold(eventName: String, now: Date = Date()) -> PolicyDecision? {
        let store = container.store
        guard let state = store.deviceState else { return nil }
        let clock = FamilyClock(identifier: state.timezone)
        let today = clock.localDate(now)
        var ledger = (store.usageLedger ?? UsageLedger(date: today)).rolled(to: today)
        if let thresholds = store.monitoringThresholds, let seconds = thresholds.first(where: { $0.name == eventName })?.seconds {
            ledger = ledger.raised(toAtLeast: seconds + ledger.foregroundSeconds)
            log.info("Threshold \(eventName) reached, counted usage raised to \(seconds)s")
        } else {
            log.warning("Threshold \(eventName) reached but no registered value was found")
        }
        store.usageLedger = ledger
        let decision = enforce(now: now)
        // Usage crossed a budget boundary: sync right away so the shared budget stays fresh.
        onUsageCrossed?()
        return decision
    }

    /// Adds foreground seconds observed by the app and re-enforces when the allowance may have run out.
    @discardableResult
    func recordForeground(seconds: Int, now: Date = Date()) -> PolicyDecision? {
        let store = container.store
        guard let state = store.deviceState, seconds > 0 else { return nil }
        let clock = FamilyClock(identifier: state.timezone)
        let today = clock.localDate(now)
        let ledger = (store.usageLedger ?? UsageLedger(date: today)).rolled(to: today).adding(seconds: seconds)
        store.usageLedger = ledger
        return enforce(now: now)
    }

    // MARK: - Warnings

    /// Warns the child from a DeviceActivity "threshold approaching" callback (about a minute before the
    /// threshold fires): 15 / 5 minutes of allowance left. Once per family day like every child notification.
    func postThresholdWarning(eventName: String, now: Date = Date()) {
        let kind: ChildNotification?
        switch eventName {
        case ActivityNames.warn15Event: kind = .allowanceBelow15
        case ActivityNames.warn5Event: kind = .allowanceBelow5
        default: kind = nil
        }
        guard let kind = kind else { return }
        postOncePerDay(kind, now: now)
    }

    /// "Device locks in less than 5 minutes" from the window interval end warning (once per family day).
    func postWindowEndWarning(now: Date = Date()) {
        postOncePerDay(.windowEndsIn5, now: now)
    }

    /// Fires a once-per-family-day child notification honouring the shared flags.
    private func postOncePerDay(_ kind: ChildNotification, now: Date) {
        let store = container.store
        guard let state = store.deviceState else { return }
        let date = FamilyClock(identifier: state.timezone).localDate(now)
        let flags = store.notificationFlags ?? NotificationFlags(date: date)
        let result = NotificationPlanner.shouldFire(kind, date: date, flags: flags)
        if result.flags != flags {
            store.notificationFlags = result.flags
        }
        if result.fire {
            container.notifier.post(kind)
        }
    }
}
