import Foundation

/// Effective limit and window for a given local date, resolved from the cached state.
/// For the date the server already resolved (`allowance.date`) the server values are used,
/// for any other date (midnight rollover while offline) the weekly config and holiday mode are applied.
public struct DayRules: Equatable, Sendable {
    public let date: LocalDate
    /// Daily limit in seconds, nil means unlimited.
    public let dailyLimitSeconds: Int?
    /// Extra time granted by the parents (only known for the server resolved date).
    public let extraSeconds: Int
    /// Allowed window, nil means unrestricted.
    public let window: TimeWindow?
    public let holiday: Bool
    /// True when the rules came straight from the server for this date.
    public let fromServer: Bool

    // MARK: - Resolution

    /// Resolves the rules for a local date.
    public static func resolve(state: DeviceState, date: LocalDate, clock: FamilyClock) -> DayRules {
        if state.allowance.date == date {
            return DayRules(date: date, dailyLimitSeconds: state.allowance.dailyLimitSeconds, extraSeconds: state.allowance.extraSeconds, window: state.window, holiday: state.allowance.holiday, fromServer: true)
        }
        return resolve(config: state.config, date: date, clock: clock)
    }

    /// Resolves the rules for a local date from the weekly configuration only.
    public static func resolve(config: DeviceConfig, date: LocalDate, clock: FamilyClock) -> DayRules {
        if let holiday = config.holiday, holiday.isActive(on: date) {
            return DayRules(date: date, dailyLimitSeconds: holiday.dailyLimitMinutes.map { $0 * 60 }, extraSeconds: 0, window: holiday.window, holiday: true, fromServer: false)
        }
        let weekday = clock.weekday(of: date)
        return DayRules(date: date, dailyLimitSeconds: config.dailyLimitSeconds(for: weekday), extraSeconds: 0, window: config.window(for: weekday), holiday: false, fromServer: false)
    }

    // MARK: - Helpers

    /// Total allowance for the day (limit + extra), nil when unlimited.
    public var totalAllowanceSeconds: Int? {
        guard let limit = dailyLimitSeconds else { return nil }
        return limit + extraSeconds
    }

    /// Whether the given seconds since midnight are inside the allowed window (always true when unrestricted).
    public func isInsideWindow(secondsSinceMidnight seconds: Int) -> Bool {
        guard let window = window else { return true }
        return window.contains(secondsSinceMidnight: seconds)
    }
}
