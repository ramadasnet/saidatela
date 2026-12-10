import Foundation

/// Names shared between the app and the DeviceActivityMonitor extension.
public enum ActivityNames {
    /// Whole day interval (00:00 - 23:59) carrying the usage threshold events.
    public static let day = "saidatela.day"
    /// Allowed window interval, used for start/end callbacks.
    public static let window = "saidatela.window"
    /// One-shot interval starting at the protection re-activation instant.
    public static let reactivate = "saidatela.reactivate"
    /// One-shot interval starting when the guardians' manual block lifts (`forceBlockedUntil`).
    public static let forceBlockEnd = "saidatela.forceBlockEnd"

    /// Usage threshold event names.
    public static let warn15Event = "saidatela.warn15"
    public static let warn5Event = "saidatela.warn5"
    public static let limitEvent = "saidatela.limit"
}

/// A usage threshold to register on the day activity.
public struct UsageThreshold: Equatable, Sendable {
    public let name: String
    /// Absolute counted usage (seconds of DeviceActivity usage since the start of the day interval) at which
    /// the event fires.
    public let seconds: Int

    public init(name: String, seconds: Int) {
        self.name = name
        self.seconds = seconds
    }
}

/// What DeviceActivity monitoring must look like for the current situation.
public struct MonitoringPlan: Equatable, Sendable {
    /// Start of the day interval.
    public let dayStart: ClockTime
    /// End of the day interval (DeviceActivity does not accept 24:00, so 23:59).
    public let dayEnd: ClockTime
    /// Usage thresholds to register (empty when unlimited or already exhausted).
    /// Only future thresholds are listed: the ones already reached are applied directly by the policy
    /// engine and the notification planner instead of waiting for DeviceActivity events.
    public let thresholds: [UsageThreshold]
    /// Allowed window to monitor for start/end callbacks (nil when unrestricted).
    public let window: TimeWindow?

    public init(dayStart: ClockTime, dayEnd: ClockTime, thresholds: [UsageThreshold], window: TimeWindow?) {
        self.dayStart = dayStart
        self.dayEnd = dayEnd
        self.thresholds = thresholds
        self.window = window
    }
}

/// Computes DeviceActivity schedules and thresholds from a policy decision.
///
/// Thresholds are absolute usage values within the day interval, expressed in the only domain DeviceActivity
/// counts: the "counted" selection minus the always allowed apps. `usage.countedSeconds` is that same domain,
/// so `countedSeconds + remaining` is the exact instant the shared budget runs out as far as DeviceActivity
/// can see it. The Saidatela app's own foreground time is part of the used time (and of `remaining`) but
/// never reaches the counted counter — the app enforces the budget live while it is in the foreground — so
/// it must not shift the thresholds.
///
/// Thresholds already reached are never registered: their side effects (the 15 / 5 minute warnings and the
/// time up shields) are applied directly by `NotificationPlanner` and `PolicyEngine` on every evaluation, so
/// time-up never depends on DeviceActivity firing already-exceeded events (undocumented behaviour). The limit
/// threshold is always in the future while `remaining > 0`, so time-up fires reliably and at the shared
/// budget point (clamped to the minimum only when less than a minute of counted usage is left).
public enum ActivityPlanner {
    /// Minimum threshold accepted (DeviceActivity rejects thresholds below one minute).
    public static let minimumThresholdSeconds = 60

    /// Builds the plan for the decision.
    public static func plan(for decision: PolicyDecision) -> MonitoringPlan {
        var thresholds: [UsageThreshold] = []
        if decision.protection.active, let remaining = decision.remainingSeconds, remaining > 0 {
            let base = decision.usage.countedSeconds
            let candidates: [(String, Int)] = [
                (ActivityNames.warn15Event, base + remaining - NotificationPlanner.fifteenMinutes),
                (ActivityNames.warn5Event, base + remaining - NotificationPlanner.fiveMinutes),
                (ActivityNames.limitEvent, base + remaining)
            ]
            for (name, seconds) in candidates where seconds > base {
                thresholds.append(UsageThreshold(name: name, seconds: max(seconds, minimumThresholdSeconds)))
            }
        }
        return MonitoringPlan(dayStart: ClockTime(hour: 0, minute: 0), dayEnd: ClockTime(hour: 23, minute: 59), thresholds: thresholds, window: decision.rules.window)
    }

    /// Maps a reached threshold event name back to the absolute usage it represents.
    public static func usage(forEvent name: String, in plan: MonitoringPlan) -> Int? {
        return plan.thresholds.first { $0.name == name }?.seconds
    }
}
