import Foundation

/// Calendar helpers bound to the family timezone. All "today" / clock computations must go through this type
/// instead of using the device timezone.
public struct FamilyClock: Sendable {
    public let timeZone: TimeZone
    public let calendar: Calendar

    // MARK: - Init

    public init(timeZone: TimeZone) {
        self.timeZone = timeZone
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        self.calendar = calendar
    }

    /// Builds a clock from an IANA identifier, falling back to the device timezone when unknown.
    public init(identifier: String) {
        self.init(timeZone: TimeZone(identifier: identifier) ?? TimeZone.current)
    }

    // MARK: - Components

    /// Local date of the instant in the family timezone.
    public func localDate(_ date: Date) -> LocalDate {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return LocalDate(year: c.year ?? 1970, month: c.month ?? 1, day: c.day ?? 1)
    }

    /// Weekday of the instant in the family timezone.
    public func weekday(_ date: Date) -> Weekday {
        let value = calendar.component(.weekday, from: date)
        return Weekday(calendarWeekday: value) ?? .mon
    }

    /// Seconds elapsed since local midnight.
    public func secondsSinceMidnight(_ date: Date) -> Int {
        let c = calendar.dateComponents([.hour, .minute, .second], from: date)
        return (c.hour ?? 0) * 3600 + (c.minute ?? 0) * 60 + (c.second ?? 0)
    }

    /// Clock time (hour and minute) of the instant.
    public func clockTime(_ date: Date) -> ClockTime {
        let c = calendar.dateComponents([.hour, .minute], from: date)
        return ClockTime(hour: c.hour ?? 0, minute: c.minute ?? 0)
    }

    // MARK: - Dates

    /// Start of the given local date.
    public func startOfDay(_ localDate: LocalDate) -> Date? {
        var c = DateComponents()
        c.year = localDate.year
        c.month = localDate.month
        c.day = localDate.day
        c.hour = 0
        c.minute = 0
        c.second = 0
        c.timeZone = timeZone
        return calendar.date(from: c)
    }

    /// Start of the local day containing the instant.
    public func startOfDay(containing date: Date) -> Date {
        return calendar.startOfDay(for: date)
    }

    /// The instant of a clock time on a local date.
    public func date(on localDate: LocalDate, at time: ClockTime) -> Date? {
        var c = DateComponents()
        c.year = localDate.year
        c.month = localDate.month
        c.day = localDate.day
        c.hour = time.hour
        c.minute = time.minute
        c.second = 0
        c.timeZone = timeZone
        return calendar.date(from: c)
    }

    /// Next local midnight after the instant.
    public func nextMidnight(after date: Date) -> Date {
        let start = calendar.startOfDay(for: date)
        return calendar.date(byAdding: .day, value: 1, to: start) ?? date.addingTimeInterval(86400)
    }

    /// Local date shifted by a number of days.
    public func localDate(_ localDate: LocalDate, adding days: Int) -> LocalDate {
        guard let start = startOfDay(localDate), let shifted = calendar.date(byAdding: .day, value: days, to: start) else {
            return localDate
        }
        return self.localDate(shifted)
    }

    /// Weekday of a local date.
    public func weekday(of localDate: LocalDate) -> Weekday {
        guard let start = startOfDay(localDate) else { return .mon }
        return weekday(start)
    }

    /// Date components (hour, minute, second and timezone) suitable for DeviceActivity schedules.
    public func scheduleComponents(_ time: ClockTime, second: Int = 0) -> DateComponents {
        var c = DateComponents()
        c.hour = time.hour
        c.minute = time.minute
        c.second = second
        c.timeZone = timeZone
        return c
    }

    /// Full date components of an instant in the family timezone (for one-shot schedules).
    public func fullComponents(_ date: Date) -> DateComponents {
        var c = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        c.timeZone = timeZone
        return c
    }
}
