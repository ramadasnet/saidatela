import Foundation
import CryptoKit

/// Salted SHA-256 hash of the offline parent PIN. Only the record is stored (in the Keychain), never the PIN itself.
public struct PinRecord: Codable, Equatable, Sendable {
    public let salt: Data
    public let hash: Data
    /// Number of hashing rounds, kept so the scheme can evolve.
    public let rounds: Int

    public init(salt: Data, hash: Data, rounds: Int) {
        self.salt = salt
        self.hash = hash
        self.rounds = rounds
    }
}

/// Creates and verifies PIN records.
///
/// Records created by this version use `currentRounds` iterations; older records verify against the round
/// count stored inside them and are re-hashed with the current scheme on the next successful PIN entry
/// (`PinHasher.needsUpgrade(record:)`).
public enum PinHasher {
    /// PINs must be 4 to 8 digits.
    public static let allowedLengths = 4...8
    /// Rounds of newly created records (moderately hardened iterated SHA-256).
    public static let currentRounds = 200_000

    /// Validates the PIN format.
    public static func isValid(pin: String) -> Bool {
        return allowedLengths.contains(pin.count) && pin.allSatisfy { $0.isASCII && $0.isNumber }
    }

    /// Hashes the PIN with a fresh random salt.
    public static func make(pin: String) -> PinRecord? {
        guard isValid(pin: pin) else { return nil }
        var salt = Data(count: 16)
        salt.withUnsafeMutableBytes { buffer in
            for i in 0..<buffer.count { buffer[i] = UInt8.random(in: 0...255) }
        }
        let hash = digest(pin: pin, salt: salt, rounds: currentRounds)
        return PinRecord(salt: salt, hash: hash, rounds: currentRounds)
    }

    /// True when a record was created with a weaker scheme and should be re-hashed after a successful verify.
    public static func needsUpgrade(record: PinRecord) -> Bool {
        return record.rounds < currentRounds
    }

    /// Hashes a new PIN away from the caller's actor. `currentRounds` is large enough to stall the UI
    /// when it runs on the main actor during setup.
    public static func makeDetached(pin: String) async -> PinRecord? {
        return await Task.detached(priority: .userInitiated) {
            PinHasher.make(pin: pin)
        }.value
    }

    /// Verifies a PIN away from the caller's actor, for the same reason as `makeDetached`.
    public static func verifyDetached(pin: String, record: PinRecord) async -> Bool {
        return await Task.detached(priority: .userInitiated) {
            PinHasher.verify(pin: pin, record: record)
        }.value
    }

    /// Constant time comparison of the PIN against a record.
    public static func verify(pin: String, record: PinRecord) -> Bool {
        guard isValid(pin: pin) else { return false }
        let candidate = digest(pin: pin, salt: record.salt, rounds: record.rounds)
        guard candidate.count == record.hash.count else { return false }
        var diff: UInt8 = 0
        for (a, b) in zip(candidate, record.hash) { diff |= a ^ b }
        return diff == 0
    }

    /// Iterated SHA-256 over salt + pin.
    private static func digest(pin: String, salt: Data, rounds: Int) -> Data {
        var value = Data(salt)
        value.append(Data(pin.utf8))
        var current = Data(SHA256.hash(data: value))
        for _ in 1..<max(1, rounds) {
            var next = Data(salt)
            next.append(current)
            current = Data(SHA256.hash(data: next))
        }
        return current
    }
}
