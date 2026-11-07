import Foundation
import SaidatelaCore
import Security

/// Login keychain wrapper for the device token. Items stay on this Mac and are only readable by this user.
final class KeychainStore {
    private let service = "net.ramadasnet.saidatela"
    private let account = "deviceToken"
    private let log = CoreLog(category: "Keychain")

    /// The bearer token returned by the pairing.
    var deviceToken: String? {
        get {
            var query = baseQuery()
            query[kSecReturnData as String] = kCFBooleanTrue
            query[kSecMatchLimit as String] = kSecMatchLimitOne
            var result: AnyObject?
            let status = SecItemCopyMatching(query as CFDictionary, &result)
            guard status == errSecSuccess, let data = result as? Data else {
                if status != errSecItemNotFound { log.warning("Keychain read failed: \(status)") }
                return nil
            }
            return String(data: data, encoding: .utf8)
        }
        set {
            guard let token = newValue, let data = token.data(using: .utf8) else {
                let status = SecItemDelete(baseQuery() as CFDictionary)
                if status != errSecSuccess && status != errSecItemNotFound { log.warning("Keychain delete failed: \(status)") }
                return
            }
            // A failed update keeps the existing item: deleting it first could drop the token.
            let status = SecItemUpdate(baseQuery() as CFDictionary, [kSecValueData as String: data] as CFDictionary)
            guard status == errSecItemNotFound else {
                if status != errSecSuccess { log.error("Keychain update failed: \(status)") }
                return
            }
            var insert = baseQuery()
            insert[kSecValueData as String] = data
            insert[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            let added = SecItemAdd(insert as CFDictionary, nil)
            if added != errSecSuccess { log.error("Keychain add failed: \(added)") }
        }
    }

    private func baseQuery() -> [String: Any] {
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecUseDataProtectionKeychain as String: true
        ]
    }
}
