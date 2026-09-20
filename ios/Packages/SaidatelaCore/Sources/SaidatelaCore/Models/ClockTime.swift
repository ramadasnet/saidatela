import Foundation

/// A local clock time (`HH:MM`, 24h) as used by windows and schedules.
/// Encoded as the `HH:MM` string from the device API.
public struct ClockTime: Hashable, Comparable, Codable, Sendable, CustomStringConvertible {
    public let hour: Int
    public let minute: Int

    // MARK: - Init

    public init(hour: Int, minute: Int) {
        self.hour = hour
        self.minute = minute
    }

    /// Parses an `HH:MM` string, returns nil when malformed.
    public init?(string: String) {
        let parts = string.split(separator: ":")
        guard parts.count == 2, let h = Int(parts[0]), let m = Int(parts[1]), (0...24).contains(h), (0...59).contains(m) else {
            return nil
        }
        if h == 24 && m != 0 {
            return nil
        }
        self.init(hour: h, minute: m)
    }

    // MARK: - Helpers

    /// Seconds since local midnight.
    public var secondsSinceMidnight: Int {
        return hour * 3600 + minute * 60
    }

    /// Minutes since local midnight.
    public var minutesSinceMidnight: Int {
        return hour * 60 + minute
    }

    /// `HH:MM` representation.
    public var description: String {
        return String(format: "%02d:%02d", hour, minute)
    }

    public static func < (lhs: ClockTime, rhs: ClockTime) -> Bool {
        return lhs.secondsSinceMidnight < rhs.secondsSinceMidnight
    }

    // MARK: - Codable

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        guard let value = ClockTime(string: raw) else {
            throw DecodingError.dataCorrupted(DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Invalid clock time \(raw)"))
        }
        self = value
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(description)
    }
}
