import Foundation

/// Everything the engine needs to decide what to enforce right now.
public struct PolicyInput: Sendable {
    public var state: DeviceState
    public var usage: UsageLedger
    public var localProtection: LocalProtectionOverride?
    public var now: Date

    public init(state: DeviceState, usage: UsageLedger, localProtection: LocalProtectionOverride? = nil, now: Date = Date()) {
        self.state = state
        self.usage = usage
        self.localProtection = localProtection
        self.now = now
    }
}

/// Result of a policy evaluation: the shield plan plus the derived facts used by the UI, notifications and scheduling.
public struct PolicyDecision: Equatable, Sendable {
    public var plan: ShieldPlan
    public var protection: ProtectionStatus
    /// Family local date of the evaluation.
    public var date: LocalDate
    /// Effective rules for that date.
    public var rules: DayRules
    /// Ledger rolled over to `date` (callers should persist it when it changed).
    public var usage: UsageLedger
    /// Estimated remaining allowance in seconds, nil when unlimited.
    public var remainingSeconds: Int?
    public var insideWindow: Bool
    /// Seconds until the window closes when inside a restricted window.
    public var secondsUntilWindowEnd: Int?
    /// Active schedule with the highest precedence (`block_all` before `allow_only`).
    public var activeSchedule: Schedule?

    public init(plan: ShieldPlan, protection: ProtectionStatus, date: LocalDate, rules: DayRules, usage: UsageLedger, remainingSeconds: Int?, insideWindow: Bool, secondsUntilWindowEnd: Int?, activeSchedule: Schedule?) {
        self.plan = plan
        self.protection = protection
        self.date = date
        self.rules = rules
        self.usage = usage
        self.remainingSeconds = remainingSeconds
        self.insideWindow = insideWindow
        self.secondsUntilWindowEnd = secondsUntilWindowEnd
        self.activeSchedule = activeSchedule
    }

    /// True when the allowance is exhausted.
    public var allowanceExhausted: Bool {
        guard let remaining = remainingSeconds else { return false }
        return remaining <= 0
    }
}

/// Pure implementation of the enforcement precedence documented in docs/device-api.md:
///
/// 1. Protection disabled → enforce nothing.
/// 2. Outside window → block everything (allow_always is NOT exempt).
/// 3. Active `block_all` schedule → block everything.
/// 4. App policy `block` → block those apps (always shielded below this point).
/// 5. Active `allow_only` schedule → block every app not in its list.
/// 6. `system.storeBlocked` → block the App Store (`settingsBlocked` is unsupported on iOS).
/// 7. Allowance exhausted → block every app not marked `allow_always`.
/// 8. Otherwise allowed.
public enum PolicyEngine {
    /// Evaluates the input and returns the decision.
    public static func evaluate(_ input: PolicyInput) -> PolicyDecision {
        let state = input.state
        let clock = FamilyClock(identifier: state.timezone)
        let now = input.now
        let date = clock.localDate(now)
        let weekday = clock.weekday(now)
        let seconds = clock.secondsSinceMidnight(now)

        let rules = DayRules.resolve(state: state, date: date, clock: clock)
        let usage = input.usage.rolled(to: date)
        let protection = ProtectionResolver.resolve(server: state.protection, local: input.localProtection, now: now)
        let remaining = usage.estimatedRemainingSeconds(rules: rules)
        let insideWindow = rules.isInsideWindow(secondsSinceMidnight: seconds)
        let untilEnd = rules.window?.secondsUntilEnd(secondsSinceMidnight: seconds)

        let allowAllApps = state.allowAllAppsUntil.map { $0 > now } ?? false
        let active = allowAllApps ? [] : state.config.schedules.filter { $0.isActive(weekday: weekday, secondsSinceMidnight: seconds) }
        let blockAll = active.first { $0.action == .blockAll }
        let allowOnly = active.first { $0.action == .allowOnly }
        let activeSchedule = blockAll ?? allowOnly

        let plan = makePlan(state: state, protection: protection, insideWindow: insideWindow, blockAll: blockAll, allowOnly: allowOnly, remaining: remaining, allowAllApps: allowAllApps)

        return PolicyDecision(plan: plan, protection: protection, date: date, rules: rules, usage: usage, remainingSeconds: remaining, insideWindow: insideWindow, secondsUntilWindowEnd: untilEnd, activeSchedule: activeSchedule)
    }

    // MARK: - Plan

    /// Applies the precedence list to produce the shield plan.
    private static func makePlan(state: DeviceState, protection: ProtectionStatus, insideWindow: Bool, blockAll: Schedule?, allowOnly: Schedule?, remaining: Int?, allowAllApps: Bool) -> ShieldPlan {
        // The plan does not cover this device: nothing is enforced, local selections included.
        guard state.restricted else { return .clear }

        // 1. Protection disabled → nothing is enforced.
        guard protection.active else { return .clear }

        // An allow-all window lifts explicit blocks, schedules and the store block until the instant passes.
        // The cached config applies again after that, including while offline. Time of day and the daily limit still apply.
        let storeBlocked = allowAllApps ? false : state.config.system.storeBlocked

        // 2. Outside the allowed window → everything, allow_always included.
        if !insideWindow {
            return ShieldPlan(categories: .all(except: []), applications: [], reason: .outsideAllowedHours, storeBlocked: storeBlocked, tamperProtection: true)
        }

        // 3. block_all schedule → everything.
        if let schedule = blockAll {
            return ShieldPlan(categories: .all(except: []), applications: [], reason: .schedule(name: schedule.name), storeBlocked: storeBlocked, tamperProtection: true)
        }

        // 4. `block` policy apps are shielded from here on, whatever else applies.
        let blocked: [SelectionKey] = allowAllApps ? [] : [.blocked]

        // 5. allow_only schedule → everything except the schedule's apps.
        if let schedule = allowOnly {
            return ShieldPlan(categories: .all(except: [.schedule(id: schedule.id)]), applications: blocked, reason: .schedule(name: schedule.name), storeBlocked: storeBlocked, tamperProtection: true)
        }

        // 7. Allowance exhausted → everything except allow_always.
        if let remaining = remaining, remaining <= 0 {
            return ShieldPlan(categories: .all(except: [.allowAlways]), applications: blocked, reason: .timeUp, storeBlocked: storeBlocked, tamperProtection: true)
        }

        // 6 + 8. Allowed, only blocked apps and the store (when configured) are shielded.
        return ShieldPlan(categories: .none, applications: blocked, reason: nil, storeBlocked: storeBlocked, tamperProtection: true)
    }
}
