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
        let today = clock.localDate(now)
        return (-1...7).flatMap { offset -> [Date] in
            let day = clock.localDate(today, adding: offset)
            guard days.contains(clock.weekday(of: day)), start != end else { return [] }
            let endDay = end > start ? day : clock.localDate(day, adding: 1)
            return [clock.date(on: day, at: start), clock.date(on: endDay, at: end)].compactMap { $0 }.filter { $0 > now }
        }.sorted()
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
