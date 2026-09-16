import Foundation

/// Parsed pairing information: the 10 character code and the optional server origin from the QR payload
/// (`chapperone://pair?code=ABCDEFGHJK&api=https://chapperone.app`).
public struct PairingPayload: Equatable, Sendable {
    public static let codeLength = 10
    /// Characters allowed by the server (uppercase letters and digits without 0 O 1 I).
    public static let allowedCharacters = Set("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")

    public let code: String
    public let apiBaseURL: URL?

    // MARK: - Init

    public init(code: String, apiBaseURL: URL? = nil) {
        self.code = code
        self.apiBaseURL = apiBaseURL
    }

    /// Normalizes manual input: trims, uppercases and removes separators.
    public static func normalize(code: String) -> String {
        return code.uppercased().filter { !$0.isWhitespace && $0 != "-" }
    }

    /// True when the code has the expected shape.
    public static func isValid(code: String) -> Bool {
        return code.count == codeLength && code.allSatisfy { allowedCharacters.contains($0) }
    }

    /// Parses a QR payload or a bare code. Returns nil when no valid code is found.
    public static func parse(_ raw: String) -> PairingPayload? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if let url = URLComponents(string: trimmed), url.scheme?.lowercased() == "chapperone" {
            guard url.host?.lowercased() == "pair" || url.path.lowercased().contains("pair") else { return nil }
            let items = url.queryItems ?? []
            guard let rawCode = items.first(where: { $0.name == "code" })?.value else { return nil }
            let code = normalize(code: rawCode)
            guard isValid(code: code) else { return nil }
            let api = items.first(where: { $0.name == "api" })?.value.flatMap { URL(string: $0) }
            return PairingPayload(code: code, apiBaseURL: api.flatMap(sanitize))
        }
        let code = normalize(code: trimmed)
        guard isValid(code: code) else { return nil }
        return PairingPayload(code: code)
    }

    /// Only http(s) origins are accepted as API base URL.
    private static func sanitize(_ url: URL) -> URL? {
        guard let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http", url.host != nil else { return nil }
        return url
    }
}
