import Foundation

/// A calendar date without time (`YYYY-MM-DD`), always expressed in the family timezone.
public struct LocalDate: Hashable, Comparable, Codable, Sendable, CustomStringConvertible {
    public let year: Int
    public let month: Int
    public let day: Int

    // MARK: - Init

    public init(year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    /// Parses a `YYYY-MM-DD` string, returns nil when malformed.
    public init?(string: String) {
        let parts = string.split(separator: "-")
        guard parts.count == 3, let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]), (1...12).contains(m), (1...31).contains(d) else {
            return nil
        }
        self.init(year: y, month: m, day: d)
    }

    // MARK: - Helpers

    /// `YYYY-MM-DD` representation.
    public var description: String {
        return String(format: "%04d-%02d-%02d", year, month, day)
    }

    /// Sortable integer key (yyyymmdd).
    private var ordinal: Int {
        return year * 10000 + month * 100 + day
    }

    public static func < (lhs: LocalDate, rhs: LocalDate) -> Bool {
        return lhs.ordinal < rhs.ordinal
    }

    // MARK: - Codable

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        guard let value = LocalDate(string: raw) else {
            throw DecodingError.dataCorrupted(DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Invalid local date \(raw)"))
        }
        self = value
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(description)
    }
}
