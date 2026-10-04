import Foundation

/// Which child notifications were already shown today (each fires once per family day).
public struct NotificationFlags: Codable, Equatable, Sendable {
    public var date: LocalDate
    public var allowanceBelow15: Bool
    public var allowanceBelow5: Bool
    public var windowEndsIn15: Bool
    public var windowEndsIn5: Bool

    public init(date: LocalDate, allowanceBelow15: Bool = false, allowanceBelow5: Bool = false, windowEndsIn15: Bool = false, windowEndsIn5: Bool = false) {
        self.date = date
        self.allowanceBelow15 = allowanceBelow15
        self.allowanceBelow5 = allowanceBelow5
        self.windowEndsIn15 = windowEndsIn15
        self.windowEndsIn5 = windowEndsIn5
    }

    /// Flags reset when the family day changed.
    public func rolled(to date: LocalDate) -> NotificationFlags {
        return date == self.date ? self : NotificationFlags(date: date)
    }
}

/// Child notification kinds.
public enum ChildNotification: String, Codable, Equatable, Sendable, CaseIterable {
    case allowanceBelow15
    case allowanceBelow5
    case windowEndsIn15
    case windowEndsIn5
    case extraTime
    case protectionIncomplete

    /// Stable identifier for `UNNotificationRequest`.
    public var identifier: String {
        return "saidatela.\(rawValue)"
    }

    /// Notification title.
    public var title: String {
        switch self {
        case .allowanceBelow15: return "15 minutes left"
        case .allowanceBelow5: return "5 minutes left"
        case .windowEndsIn15: return "Device locks in 15 minutes"
        case .windowEndsIn5: return "Device locks in 5 minutes"
        case .extraTime: return "Extra time"
        case .protectionIncomplete: return "Protection incomplete"
        }
    }

    /// Notification body.
    public var body: String {
        switch self {
        case .allowanceBelow15: return "You have less than 15 minutes of screen time left today."
        case .allowanceBelow5: return "You have less than 5 minutes of screen time left today."
        case .windowEndsIn15: return "Your allowed hours end in less than 15 minutes."
        case .windowEndsIn5: return "Your allowed hours end in less than 5 minutes."
        case .extraTime: return "Your parents gave you extra time."
        case .protectionIncomplete: return "Screen Time permission was removed. Open Saidatela to restore the protection."
        }
    }
}

/// A notification to schedule at a given instant.
public struct ScheduledNotification: Equatable, Sendable {
    public let kind: ChildNotification
    public let fireAt: Date

    public init(kind: ChildNotification, fireAt: Date) {
        self.kind = kind
        self.fireAt = fireAt
    }
}

/// Decides which child notifications must fire now (allowance) or be scheduled (window end).
public enum NotificationPlanner {
    public static let fifteenMinutes = 15 * 60
    public static let fiveMinutes = 5 * 60

    /// Allowance notifications to show immediately given the current decision and today's flags.
    /// Returns the kinds to fire and the updated flags.
    public static func allowanceAlerts(decision: PolicyDecision, flags: NotificationFlags) -> (fire: [ChildNotification], flags: NotificationFlags) {
        var flags = flags.rolled(to: decision.date)
        var fire: [ChildNotification] = []
        guard decision.protection.active, let remaining = decision.remainingSeconds, remaining > 0 else {
            return (fire, flags)
        }
        if remaining <= fiveMinutes, !flags.allowanceBelow5 {
            flags.allowanceBelow5 = true
            flags.allowanceBelow15 = true
            fire.append(.allowanceBelow5)
        } else if remaining <= fifteenMinutes, !flags.allowanceBelow15 {
            flags.allowanceBelow15 = true
            fire.append(.allowanceBelow15)
        }
        return (fire, flags)
    }

    /// Time based notifications for today's window end (15 and 5 minutes before), only those still in the future.
    public static func windowAlerts(decision: PolicyDecision, clock: FamilyClock, now: Date) -> [ScheduledNotification] {
        guard decision.protection.active, let window = decision.rules.window else { return [] }
        guard var end = clock.date(on: decision.date, at: window.end) else { return [] }
        // Windows spanning midnight end on the following day.
        if window.spansMidnight, let start = clock.date(on: decision.date, at: window.start), now >= start {
            if let nextDay = clock.calendar.date(byAdding: .day, value: 1, to: end) {
                end = nextDay
            } else {
                end = end.addingTimeInterval(86400)
            }
        }
        var result: [ScheduledNotification] = []
        let at15 = end.addingTimeInterval(TimeInterval(-fifteenMinutes))
        let at5 = end.addingTimeInterval(TimeInterval(-fiveMinutes))
        if at15 > now { result.append(ScheduledNotification(kind: .windowEndsIn15, fireAt: at15)) }
        if at5 > now { result.append(ScheduledNotification(kind: .windowEndsIn5, fireAt: at5)) }
        return result
    }

    /// Marks a once-per-family-day child notification as fired. Returns whether it must be shown now and the
    /// updated flags. Used by the DeviceActivity warning callbacks (threshold / interval about to be reached),
    /// which post directly instead of going through `allowanceAlerts`.
    public static func shouldFire(_ kind: ChildNotification, date: LocalDate, flags: NotificationFlags) -> (fire: Bool, flags: NotificationFlags) {
        var flags = flags.rolled(to: date)
        switch kind {
        case .allowanceBelow15:
            guard !flags.allowanceBelow15 else { return (false, flags) }
            flags.allowanceBelow15 = true
        case .allowanceBelow5:
            guard !flags.allowanceBelow5 else { return (false, flags) }
            flags.allowanceBelow5 = true
            flags.allowanceBelow15 = true
        case .windowEndsIn15:
            guard !flags.windowEndsIn15 else { return (false, flags) }
            flags.windowEndsIn15 = true
        case .windowEndsIn5:
            guard !flags.windowEndsIn5 else { return (false, flags) }
            flags.windowEndsIn5 = true
        case .extraTime, .protectionIncomplete:
            // Not once-per-day warnings.
            return (false, flags)
        }
        return (true, flags)
    }
}
