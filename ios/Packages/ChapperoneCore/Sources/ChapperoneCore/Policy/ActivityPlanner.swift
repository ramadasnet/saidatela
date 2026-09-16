import Foundation

/// Names shared between the app and the DeviceActivityMonitor extension.
public enum ActivityNames {
    /// Whole day interval (00:00 - 23:59) carrying the usage threshold events.
    public static let day = "chapperone.day"
    /// Allowed window interval, used for start/end callbacks.
    public static let window = "chapperone.window"
    /// One-shot interval starting at the protection re-activation instant.
    public static let reactivate = "chapperone.reactivate"

    /// Usage threshold event names.
    public static let warn15Event = "chapperone.warn15"
    public static let warn5Event = "chapperone.warn5"
    public static let limitEvent = "chapperone.limit"
}

/// A usage threshold to register on the day activity.
public struct UsageThreshold: Equatable, Sendable {
    public let name: String
    /// Absolute usage (seconds since the start of the day interval) at which the event fires.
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
/// Thresholds are absolute usage values within the day interval: DeviceActivity counts the usage of the monitored apps
/// since the interval start, so "remaining allowance" is translated into `usedSoFar + remaining`. Thresholds already
/// exceeded fire immediately when monitoring starts, which is the desired behaviour.
public enum ActivityPlanner {
    /// Minimum threshold accepted (DeviceActivity rejects thresholds below one minute).
    public static let minimumThresholdSeconds = 60

    /// Builds the plan for the decision.
    public static func plan(for decision: PolicyDecision) -> MonitoringPlan {
        var thresholds: [UsageThreshold] = []
        if decision.protection.active, let remaining = decision.remainingSeconds, remaining > 0 {
            let base = decision.usage.usedSeconds
            let candidates: [(String, Int)] = [
                (ActivityNames.warn15Event, base + remaining - NotificationPlanner.fifteenMinutes),
                (ActivityNames.warn5Event, base + remaining - NotificationPlanner.fiveMinutes),
                (ActivityNames.limitEvent, base + remaining)
            ]
            for (name, seconds) in candidates where seconds > base && seconds >= minimumThresholdSeconds {
                thresholds.append(UsageThreshold(name: name, seconds: seconds))
            }
        }
        return MonitoringPlan(dayStart: ClockTime(hour: 0, minute: 0), dayEnd: ClockTime(hour: 23, minute: 59), thresholds: thresholds, window: decision.rules.window)
    }

    /// Maps a reached threshold event name back to the absolute usage it represents.
    public static func usage(forEvent name: String, in plan: MonitoringPlan) -> Int? {
        return plan.thresholds.first { $0.name == name }?.seconds
    }
}
