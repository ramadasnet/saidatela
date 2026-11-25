import Foundation

public struct LocationSchedule: Codable, Equatable, Sendable {
    public var id: String
    public var name: String
    public var days: [Weekday]
    public var start: ClockTime
    public var end: ClockTime
    public var latitude: Double
    public var longitude: Double
    public var radiusMeters: Int

    public init(id: String, name: String, days: [Weekday], start: ClockTime, end: ClockTime, latitude: Double, longitude: Double, radiusMeters: Int) {
        self.id = id
        self.name = name
        self.days = days
        self.start = start
        self.end = end
        self.latitude = latitude
        self.longitude = longitude
        self.radiusMeters = radiusMeters
    }

    public func isActive(at now: Date, clock: FamilyClock) -> Bool {
        let weekday = clock.weekday(now)
        let seconds = clock.secondsSinceMidnight(now)
        if start < end {
            return days.contains(weekday) && seconds >= start.secondsSinceMidnight && seconds < end.secondsSinceMidnight
        }
        guard start > end else { return false }
        if seconds >= start.secondsSinceMidnight { return days.contains(weekday) }
        let yesterday = clock.localDate(clock.localDate(now), adding: -1)
        return seconds < end.secondsSinceMidnight && days.contains(clock.weekday(of: yesterday))
    }

    public func upcomingBoundaries(after now: Date, clock: FamilyClock) -> [Date] {
        return occurrences(around: now, clock: clock).flatMap { [$0.start, $0.end].compactMap { $0 } }.filter { $0 > now }.sorted()
    }

    public func trackingState(at now: Date, clock: FamilyClock, leadIn: TimeInterval) -> (active: Bool, nextCheck: Date?) {
        var tracking = TrackingCalendar()
        return tracking.state(for: [self], at: now, clock: clock, leadIn: leadIn)
    }

    public struct TrackingCalendar {
        private var schedules: [LocationSchedule] = []
        private var day: LocalDate?
        private var timeZone: TimeZone?
        private var starts: [Date] = []
        private var ends: [Date] = []

        public init() {}

        public mutating func state(for schedules: [LocationSchedule], at now: Date, clock: FamilyClock, leadIn: TimeInterval) -> (active: Bool, nextCheck: Date?) {
            let day = clock.localDate(now)
            if self.schedules != schedules || self.day != day || timeZone != clock.timeZone {
                let occurrences = schedules.flatMap { $0.occurrences(around: now, clock: clock) }
                starts = occurrences.compactMap { $0.start }
                ends = occurrences.compactMap { $0.end }
                self.schedules = schedules
                self.day = day
                timeZone = clock.timeZone
            }
            let leadInEnd = now.addingTimeInterval(leadIn)
            let nextStart = starts.lazy.map { $0.addingTimeInterval(-leadIn) }.filter { $0 > now }.min()
            let nextEnd = ends.lazy.filter { $0 > now }.min()
            let active = schedules.contains { $0.isActive(at: now, clock: clock) } || starts.contains { now <= $0 && $0 <= leadInEnd }
            return (active, [nextStart, nextEnd].compactMap { $0 }.min())
        }
    }

    private func occurrences(around now: Date, clock: FamilyClock) -> [(start: Date?, end: Date?)] {
        let today = clock.localDate(now)
        return (-1...7).compactMap { offset -> (start: Date?, end: Date?)? in
            let day = clock.localDate(today, adding: offset)
            guard days.contains(clock.weekday(of: day)), start != end else { return nil }
            let endDay = end > start ? day : clock.localDate(day, adding: 1)
            return (Self.boundary(on: day, at: start, clock: clock), Self.boundary(on: endDay, at: end, clock: clock))
        }
    }

    /// Instant a clock time is reached on a local date. When the time falls in a skipped hour (spring clock change)
    /// the boundary is the transition itself, the first instant whose local time is past it, which is also when
    /// `isActive` flips; the calendar would otherwise move it forward by the length of the gap.
    static func boundary(on day: LocalDate, at time: ClockTime, clock: FamilyClock) -> Date? {
        guard let date = clock.date(on: day, at: time) else { return nil }
        let overshoot = clock.secondsSinceMidnight(date) - time.secondsSinceMidnight
        guard clock.localDate(date) == day, overshoot > 0,
              let transition = clock.timeZone.nextDaylightSavingTimeTransition(after: date.addingTimeInterval(-Double(overshoot) - 1)),
              transition <= date else { return date }
        return transition
    }
}

public struct LocationFix: Codable, Equatable, Sendable {
    public let latitude: Double
    public let longitude: Double
    public let accuracyMeters: Double
    public let at: Date

    public init(latitude: Double, longitude: Double, accuracyMeters: Double, at: Date) {
        self.latitude = latitude
        self.longitude = longitude
        self.accuracyMeters = accuracyMeters
        self.at = at
    }

    public var expiresAt: Date { at.addingTimeInterval(60) }

    public func isInside(_ rule: LocationSchedule, now: Date) -> Bool {
        guard now >= at, now < expiresAt, accuracyMeters > 0, accuracyMeters <= min(100, Double(rule.radiusMeters) / 2) else { return false }
        let distance = AutoLocationGuard.distanceMeters(fromLatitude: latitude, fromLongitude: longitude, toLatitude: rule.latitude, toLongitude: rule.longitude)
        return distance + accuracyMeters <= Double(rule.radiusMeters)
    }
}
