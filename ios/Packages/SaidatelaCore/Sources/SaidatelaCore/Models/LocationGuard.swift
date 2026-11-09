import Foundation

/// Movement baseline for the client-side upload guard: the last accepted position (automatic or manual).
/// `at` is only the time of the last accepted automatic report, and the epoch when there was none.
public struct AutoLocationFix: Codable, Equatable, Sendable {
    public var at: Date
    public var latitude: Double
    public var longitude: Double
    public var accuracyMeters: Double

    public init(at: Date, latitude: Double, longitude: Double, accuracyMeters: Double) {
        self.at = at
        self.latitude = latitude
        self.longitude = longitude
        self.accuracyMeters = accuracyMeters
    }
}

/// Client-side copy of the server's five-minute and meaningful-movement automatic location guard.
public enum AutoLocationGuard {
    public static let minimumInterval: TimeInterval = 5 * 60
    public static let minimumDistanceMeters: Double = 100

    public static func shouldSend(now: Date, previous: AutoLocationFix?, latitude: Double, longitude: Double, accuracyMeters: Double) -> Bool {
        if let previous = previous, now.timeIntervalSince(previous.at) < minimumInterval { return false }
        guard let previous = previous else { return true }
        return distanceMeters(fromLatitude: previous.latitude, fromLongitude: previous.longitude, toLatitude: latitude, toLongitude: longitude) > max(minimumDistanceMeters, previous.accuracyMeters + accuracyMeters)
    }

    public static func distanceMeters(fromLatitude: Double, fromLongitude: Double, toLatitude: Double, toLongitude: Double) -> Double {
        let radians = Double.pi / 180
        let latitude = (toLatitude - fromLatitude) * radians
        let longitudeDelta = (toLongitude - fromLongitude) * radians
        let firstLatitude = fromLatitude * radians
        let secondLatitude = toLatitude * radians
        let a = sin(latitude / 2) * sin(latitude / 2) + cos(firstLatitude) * cos(secondLatitude) * sin(longitudeDelta / 2) * sin(longitudeDelta / 2)
        return 6_371_000 * 2 * asin(sqrt(min(1, a)))
    }
}
