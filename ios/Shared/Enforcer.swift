import Foundation
import ChapperoneCore

/// Runs the policy engine against the cached state and applies the result: shields, usage ledger rollover,
/// expired protection pauses and allowance notifications. Used by the app and by the monitor extension so
/// enforcement is identical whoever triggers it (foreground, background refresh, DeviceActivity callback).
final class Enforcer {
    private let container: SharedContainer
    private let log = CoreLog(category: "Enforcer")

    // MARK: - Init

    init(container: SharedContainer = .shared) {
        self.container = container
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
        let input = PolicyInput(state: state, usage: ledger, localProtection: store.localProtection, now: now)
        let decision = PolicyEngine.evaluate(input)

        // Persist the rolled over ledger so every process shares the same day counter.
        if decision.usage != ledger {
            store.usageLedger = decision.usage
        }

        // A local pause timer expired: protection is back, tell the server (queued when offline).
        if decision.protection.expiredOverride {
            store.localProtection = nil
            store.enqueue(protectionReport: ProtectionRequest(active: true, method: "auto"))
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

    /// Records usage counted by a DeviceActivity threshold and re-enforces.
    @discardableResult
    func recordThreshold(eventName: String, now: Date = Date()) -> PolicyDecision? {
        let store = container.store
        guard let state = store.deviceState else { return nil }
        let clock = FamilyClock(identifier: state.timezone)
        let today = clock.localDate(now)
        var ledger = (store.usageLedger ?? UsageLedger(date: today)).rolled(to: today)
        if let thresholds = store.monitoringThresholds, let seconds = thresholds.first(where: { $0.name == eventName })?.seconds {
            ledger = ledger.raised(toAtLeast: seconds)
            log.info("Threshold \(eventName) reached, usage raised to \(seconds)s")
        } else {
            log.warning("Threshold \(eventName) reached but no registered value was found")
        }
        store.usageLedger = ledger
        return enforce(now: now)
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
}
