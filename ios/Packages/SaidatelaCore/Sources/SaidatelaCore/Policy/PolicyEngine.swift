import Foundation

/// Everything the engine needs to decide what to enforce right now.
public struct PolicyInput: Sendable {
    public var state: DeviceState
    public var usage: UsageLedger
    public var localProtection: LocalProtectionOverride?
    public var now: Date
    public var locationFix: LocationFix?

    public init(state: DeviceState, usage: UsageLedger, localProtection: LocalProtectionOverride? = nil, now: Date = Date(), locationFix: LocationFix? = nil) {
        self.state = state
        self.usage = usage
        self.localProtection = localProtection
        self.now = now
        self.locationFix = locationFix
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
    /// The guardians' manual block applies right now (`forceBlocked`, before `forceBlockedUntil`).
    public var forceBlocked: Bool

    public init(plan: ShieldPlan, protection: ProtectionStatus, date: LocalDate, rules: DayRules, usage: UsageLedger, remainingSeconds: Int?, insideWindow: Bool, secondsUntilWindowEnd: Int?, activeSchedule: Schedule?, forceBlocked: Bool = false) {
        self.plan = plan
        self.protection = protection
        self.date = date
        self.rules = rules
        self.usage = usage
        self.remainingSeconds = remainingSeconds
        self.insideWindow = insideWindow
        self.secondsUntilWindowEnd = secondsUntilWindowEnd
        self.activeSchedule = activeSchedule
        self.forceBlocked = forceBlocked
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
/// 2. Manual block by the guardians (`forceBlocked`, until `forceBlockedUntil`) → block everything.
/// 3. Outside window → block everything (allow_always is NOT exempt).
/// 4. Active `block_all` schedule → block everything.
/// 5. App policy `block` → block those apps (always shielded below this point).
/// 6. Active `allow_only` schedule → block every app not in its list.
/// 7. `system.storeBlocked` → block the App Store (`settingsBlocked` is unsupported on iOS).
/// 8. Allowance exhausted → block every app not marked `allow_always`.
/// 9. Otherwise allowed.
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
        let forceBlocked = state.isForceBlocked(at: now)
        let active = allowAllApps ? [] : state.config.schedules.filter { $0.isActive(weekday: weekday, secondsSinceMidnight: seconds) }
        let blockAll = active.first { $0.action == .blockAll }
        let allowOnly = active.first { $0.action == .allowOnly }
        let activeSchedule = blockAll ?? allowOnly
        let locationRules = allowAllApps ? [] : state.config.locationSchedules.filter { $0.isActive(at: now, clock: clock) }
        let locationBlock = locationRules.first {
            state.config.privacyMode || input.locationFix?.isInside($0, now: now) != true
        }

        let plan = makePlan(state: state, protection: protection, forceBlocked: forceBlocked, insideWindow: insideWindow, blockAll: blockAll, allowOnly: allowOnly, locationBlock: locationBlock, locationRuleActive: !locationRules.isEmpty, remaining: remaining, allowAllApps: allowAllApps)

        return PolicyDecision(plan: plan, protection: protection, date: date, rules: rules, usage: usage, remainingSeconds: remaining, insideWindow: insideWindow, secondsUntilWindowEnd: untilEnd, activeSchedule: activeSchedule, forceBlocked: forceBlocked)
    }

    // MARK: - Plan

    /// Applies the precedence list to produce the shield plan.
    private static func makePlan(state: DeviceState, protection: ProtectionStatus, forceBlocked: Bool, insideWindow: Bool, blockAll: Schedule?, allowOnly: Schedule?, locationBlock: LocationSchedule?, locationRuleActive: Bool, remaining: Int?, allowAllApps: Bool) -> ShieldPlan {
        // The plan does not cover this device: nothing is enforced, local selections included.
        guard state.restricted else { return .clear }

        // 1. Protection disabled → nothing is enforced.
        guard protection.active else { return .clear }

        // An allow-all window lifts explicit blocks, schedules and the store block until the instant passes.
        // The cached config applies again after that, including while offline. Time of day and the daily limit still apply.
        let storeBlocked = allowAllApps ? false : state.config.system.storeBlocked

        // 2. Manual block by the guardians → everything, allow_always included, until it lifts.
        if forceBlocked {
            return ShieldPlan(categories: .all(except: []), applications: [], reason: .manualBlock, storeBlocked: storeBlocked, tamperProtection: true)
        }

        // 3. Outside the allowed window → everything, allow_always included.
        if !insideWindow {
            return ShieldPlan(categories: .all(except: []), applications: [], reason: .outsideAllowedHours, storeBlocked: storeBlocked, tamperProtection: true)
        }

        // 4. block_all schedule → everything.
        if let schedule = blockAll {
            return ShieldPlan(categories: .all(except: []), applications: [], reason: .schedule(name: schedule.name), storeBlocked: storeBlocked, tamperProtection: true)
        }

        // 5. `block` policy apps are shielded from here on, whatever else applies.
        let blocked: [SelectionKey] = allowAllApps ? [] : [.blocked]

        let timeUp = remaining.map { $0 <= 0 } ?? false
        // 6. allow_only schedule → everything except the schedule's apps, further limited by a location rule.
        if let schedule = allowOnly {
            let categories: ShieldPlan.Categories = locationBlock != nil || (locationRuleActive && timeUp) ? .allExceptIntersection([.schedule(id: schedule.id), .allowAlways]) : .all(except: [.schedule(id: schedule.id)])
            let reason: BlockReason = locationRuleActive && locationBlock == nil && timeUp ? .timeUp : .schedule(name: schedule.name)
            return ShieldPlan(categories: categories, applications: blocked, reason: reason, storeBlocked: storeBlocked, tamperProtection: true)
        }

        if let schedule = locationBlock {
            return ShieldPlan(categories: .all(except: [.allowAlways]), applications: blocked, reason: .schedule(name: schedule.name), storeBlocked: storeBlocked, tamperProtection: true)
        }

        // 8. Allowance exhausted → everything except allow_always.
        if timeUp {
            return ShieldPlan(categories: .all(except: [.allowAlways]), applications: blocked, reason: .timeUp, storeBlocked: storeBlocked, tamperProtection: true)
        }

        // 7 + 9. Allowed, only blocked apps and the store (when configured) are shielded.
        return ShieldPlan(categories: .none, applications: blocked, reason: nil, storeBlocked: storeBlocked, tamperProtection: true)
    }
}
