import Foundation
import Security
import ChapperoneCore

/// Keychain wrapper shared by the app and extensions through the App Group access group.
/// Stores the device token and the PIN record; both must survive app restarts but not device restores.
final class KeychainStore {
    /// Keychain item keys.
    enum Key: String {
        case deviceToken = "deviceToken"
        case pinRecord = "pinRecord"
    }

    private let service: String
    private let accessGroup: String
    private let log = CoreLog(category: "Keychain")

    // MARK: - Init

    init(service: String = AppGroup.keychainService, accessGroup: String = AppGroup.keychainAccessGroup) {
        self.service = service
        self.accessGroup = accessGroup
    }

    // MARK: - Data access

    /// Reads raw data for a key.
    func data(for key: Key) -> Data? {
        var query = baseQuery(key)
        query[kSecReturnData as String] = kCFBooleanTrue
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess else {
            if status != errSecItemNotFound { log.warning("Keychain read failed for \(key.rawValue): \(status)") }
            return nil
        }
        return result as? Data
    }

    /// Writes (or replaces) raw data for a key. Items are only available after first unlock so background
    /// syncs keep working, and never migrate to another device.
    func set(_ data: Data, for key: Key) {
        let query = baseQuery(key)
        let updateAttributes: [String: Any] = [
            kSecValueData as String: data
        ]
        let status = SecItemUpdate(query as CFDictionary, updateAttributes as CFDictionary)
        if status == errSecItemNotFound {
            var insert = query
            insert[kSecValueData as String] = data
            insert[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            let addStatus = SecItemAdd(insert as CFDictionary, nil)
            if addStatus != errSecSuccess { log.error("Keychain add failed for \(key.rawValue): \(addStatus)") }
        } else if status != errSecSuccess {
            // SecItemUpdate failed with another error (e.g. legacy item without accessibility attribute), delete and re-add.
            SecItemDelete(query as CFDictionary)
            var insert = query
            insert[kSecValueData as String] = data
            insert[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            let addStatus = SecItemAdd(insert as CFDictionary, nil)
            if addStatus != errSecSuccess { log.error("Keychain update fallback failed for \(key.rawValue): \(addStatus)") }
        }
    }

    /// Removes a key.
    func remove(_ key: Key) {
        let status = SecItemDelete(baseQuery(key) as CFDictionary)
        if status != errSecSuccess && status != errSecItemNotFound { log.warning("Keychain delete failed for \(key.rawValue): \(status)") }
    }

    /// Removes every Chapperone item (unlink).
    func removeAll() {
        remove(.deviceToken)
        remove(.pinRecord)
    }

    // MARK: - Typed helpers

    /// Device bearer token.
    var deviceToken: String? {
        get { return data(for: .deviceToken).flatMap { String(data: $0, encoding: .utf8) } }
        set {
            if let value = newValue, let data = value.data(using: .utf8) { set(data, for: .deviceToken) } else { remove(.deviceToken) }
        }
    }

    /// Salted PIN hash, nil when no PIN is configured.
    var pinRecord: PinRecord? {
        get { return data(for: .pinRecord).flatMap { try? JSONCoding.decoder.decode(PinRecord.self, from: $0) } }
        set {
            if let value = newValue, let data = try? JSONCoding.encoder.encode(value) { set(data, for: .pinRecord) } else { remove(.pinRecord) }
        }
    }

    // MARK: - Query

    /// Base attributes identifying an item.
    private func baseQuery(_ key: Key) -> [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key.rawValue
        ]
        #if !targetEnvironment(simulator)
        // The simulator does not enforce access groups and rejects unknown ones.
        query[kSecAttrAccessGroup as String] = accessGroup
        #endif
        return query
    }
}
