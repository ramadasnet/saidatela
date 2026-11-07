import Foundation
import CryptoKit

/// Offline verification of guardian codes (TOTP, RFC 6238 with HMAC-SHA256), following
/// docs/device-api.md "Guardian codes".
public enum GuardianCode {
    /// Strips spaces and dashes. Returns nil when anything else than ASCII digits is left.
    public static func normalize(_ input: String) -> String? {
        let stripped = input.filter { $0 != " " && $0 != "-" }
        guard !stripped.isEmpty, stripped.allSatisfy({ $0.isASCII && $0.isNumber }) else { return nil }
        return stripped
    }

    /// Time step counter of an instant.
    public static func counter(at date: Date, periodSeconds: Int) -> Int64 {
        return Int64((date.timeIntervalSince1970 / Double(periodSeconds)).rounded(.down))
    }

    /// Code of a counter, left padded with zeros to `digits` characters.
    public static func code(key: Data, counter: Int64, digits: Int) -> String {
        var bigEndian = UInt64(bitPattern: counter).bigEndian
        let message = Data(bytes: &bigEndian, count: MemoryLayout<UInt64>.size)
        let hash = Array(HMAC<SHA256>.authenticationCode(for: message, using: SymmetricKey(data: key)))
        let offset = Int(hash[hash.count - 1] & 0x0f)
        let value = (UInt64(hash[offset] & 0x7f) << 24) | (UInt64(hash[offset + 1]) << 16) | (UInt64(hash[offset + 2]) << 8) | UInt64(hash[offset + 3])
        var modulus: UInt64 = 1
        for _ in 0..<digits { modulus *= 10 }
        let text = String(value % modulus)
        return String(repeating: "0", count: max(0, digits - text.count)) + text
    }

    /// Verifies a code typed by a guardian. Returns the matched counter (to be stored as the last accepted one)
    /// or nil when the code is malformed, wrong, outside the tolerance window or not newer than
    /// `lastAcceptedCounter`.
    public static func verify(_ input: String, settings: GuardianCodeSettings, at date: Date, lastAcceptedCounter: Int64?) -> Int64? {
        guard (1...10).contains(settings.digits), settings.periodSeconds > 0, settings.toleranceSteps >= 0,
              let candidate = normalize(input), candidate.count == settings.digits,
              let key = decodeBase64URL(settings.secret), !key.isEmpty else { return nil }
        let current = counter(at: date, periodSeconds: settings.periodSeconds)
        let tolerance = Int64(settings.toleranceSteps)
        var matched: Int64?
        for step in (current - tolerance)...(current + tolerance) where step >= 0 && step > (lastAcceptedCounter ?? -1) {
            if constantTimeEquals(code(key: key, counter: step, digits: settings.digits), candidate) && matched == nil {
                matched = step
            }
        }
        return matched
    }

    // MARK: - Helpers

    /// Decodes base64url without padding.
    static func decodeBase64URL(_ value: String) -> Data? {
        var base64 = value.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
        return Data(base64Encoded: base64)
    }

    /// Compares two strings of the same length without returning early.
    private static func constantTimeEquals(_ a: String, _ b: String) -> Bool {
        let left = Array(a.utf8)
        let right = Array(b.utf8)
        guard left.count == right.count else { return false }
        var diff: UInt8 = 0
        for (x, y) in zip(left, right) { diff |= x ^ y }
        return diff == 0
    }
}
