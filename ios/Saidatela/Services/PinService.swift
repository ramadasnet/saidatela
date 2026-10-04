import Foundation
import SaidatelaCore

/// Offline parent PIN: stored as a salted hash in the Keychain, verified locally.
final class PinService {
    private let keychain: KeychainStore
    private let log = CoreLog(category: "PIN")

    // MARK: - Init

    init(keychain: KeychainStore) {
        self.keychain = keychain
    }

    // MARK: - API

    /// True when a PIN exists.
    var isConfigured: Bool {
        return keychain.pinRecord != nil
    }

    /// Validates the format (4-8 digits).
    func isValid(_ pin: String) -> Bool {
        return PinHasher.isValid(pin: pin)
    }

    /// Stores a new PIN, replacing any previous one. Returns false when the format is invalid.
    /// Hashing runs off the caller's actor.
    @discardableResult
    func set(_ pin: String) async -> Bool {
        guard let record = await PinHasher.makeDetached(pin: pin) else { return false }
        keychain.pinRecord = record
        log.info("PIN configured")
        return true
    }

    /// Verifies a PIN against the stored record. Records created with the weaker legacy scheme are re-hashed
    /// with the current one once the PIN was entered correctly (migration on next PIN entry).
    /// Hashing runs off the caller's actor.
    func verify(_ pin: String) async -> Bool {
        guard let record = keychain.pinRecord else { return false }
        guard await PinHasher.verifyDetached(pin: pin, record: record) else { return false }
        if PinHasher.needsUpgrade(record: record), let upgraded = await PinHasher.makeDetached(pin: pin) {
            keychain.pinRecord = upgraded
            log.info("PIN record upgraded to \(PinHasher.currentRounds) rounds")
        }
        return true
    }

    /// Removes the PIN.
    func remove() {
        keychain.pinRecord = nil
        log.info("PIN removed")
    }
}
