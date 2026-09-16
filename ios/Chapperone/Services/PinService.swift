import Foundation
import ChapperoneCore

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
    @discardableResult
    func set(_ pin: String) -> Bool {
        guard let record = PinHasher.make(pin: pin) else { return false }
        keychain.pinRecord = record
        log.info("PIN configured")
        return true
    }

    /// Verifies a PIN against the stored record.
    func verify(_ pin: String) -> Bool {
        guard let record = keychain.pinRecord else { return false }
        return PinHasher.verify(pin: pin, record: record)
    }

    /// Removes the PIN.
    func remove() {
        keychain.pinRecord = nil
        log.info("PIN removed")
    }
}
