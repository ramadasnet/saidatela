import Foundation

/// Allowed time of day window (`{"start": "08:00", "end": "21:00"}`).
public struct TimeWindow: Hashable, Codable, Sendable {
    public let start: ClockTime
    public let end: ClockTime

    // MARK: - Init

    public init(start: ClockTime, end: ClockTime) {
        self.start = start
        self.end = end
    }

    // MARK: - Helpers

    /// True when the window wraps past midnight (end is before start).
    public var spansMidnight: Bool {
        return end < start
    }

    /// Whether the given number of seconds since local midnight lies inside the window (start inclusive, end exclusive).
    public func contains(secondsSinceMidnight seconds: Int) -> Bool {
        if spansMidnight {
            return seconds >= start.secondsSinceMidnight || seconds < end.secondsSinceMidnight
        }
        return seconds >= start.secondsSinceMidnight && seconds < end.secondsSinceMidnight
    }

    /// Seconds until the window closes for a moment inside the window, nil when outside.
    public func secondsUntilEnd(secondsSinceMidnight seconds: Int) -> Int? {
        guard contains(secondsSinceMidnight: seconds) else { return nil }
        var end = self.end.secondsSinceMidnight
        if spansMidnight && seconds >= start.secondsSinceMidnight {
            end += 86400
        }
        return max(0, end - seconds)
    }

    /// Human readable `start - end` in the user's locale (`08:00 - 21:00`, `8:00 AM - 9:00 PM`).
    public var label: String {
        return "\(Self.localized(start)) - \(Self.localized(end))"
    }

    /// Clock time formatted with the user's time style (12 or 24 hour).
    private static func localized(_ time: ClockTime) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .current
        guard let date = calendar.date(from: DateComponents(year: 2000, month: 1, day: 1, hour: time.hour, minute: time.minute)) else {
            return time.description
        }
        return date.formatted(Date.FormatStyle(date: .omitted, time: .shortened, timeZone: calendar.timeZone))
    }
}
