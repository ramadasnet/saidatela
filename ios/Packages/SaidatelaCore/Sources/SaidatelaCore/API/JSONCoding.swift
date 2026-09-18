import Foundation

/// JSON encoder/decoder configured for the device API: ISO 8601 UTC timestamps with fractional seconds.
public enum JSONCoding {
    /// Parses both `2026-09-16T19:00:00.000Z` and `2026-09-16T19:00:00Z`.
    private static let fractionalFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let plainFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    /// Decoder accepting ISO 8601 dates with or without fractional seconds.
    public static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { decoder in
            let raw = try decoder.singleValueContainer().decode(String.self)
            if let date = fractionalFormatter.date(from: raw) ?? plainFormatter.date(from: raw) {
                return date
            }
            throw DecodingError.dataCorrupted(DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Invalid ISO 8601 date \(raw)"))
        }
        return d
    }()

    /// Encoder producing ISO 8601 UTC dates with milliseconds.
    public static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(fractionalFormatter.string(from: date))
        }
        return e
    }()

    /// Formats a date as the API string representation.
    public static func string(from date: Date) -> String {
        return fractionalFormatter.string(from: date)
    }

    /// Parses an API date string.
    public static func date(from string: String) -> Date? {
        return fractionalFormatter.date(from: string) ?? plainFormatter.date(from: string)
    }
}
