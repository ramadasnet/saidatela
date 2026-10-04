import Foundation

/// Identifiers shared by the app and its extensions. The App Group id doubles as the Keychain access group so no
/// team prefix is needed (iOS accepts app group identifiers in `kSecAttrAccessGroup`).
enum AppGroup {
    /// App Group container shared by all targets.
    static let identifier = "group.net.ramadasnet.saidatela"
    /// Keychain access group (same as the App Group).
    static let keychainAccessGroup = identifier
    /// Keychain service name.
    static let keychainService = "net.ramadasnet.saidatela"
    /// Custom URL scheme handled by the app (`saidatela://pair?...`).
    static let urlScheme = "saidatela"
    /// Bundle id of the main app, used by extensions to build deep links.
    static let appBundleId = "net.ramadasnet.saidatela"

    /// App Group container directory: the coordinated queue files live here so the app and the extensions
    /// can enqueue without clobbering each other. Nil when the group is unavailable (unit tests).
    static var containerURL: URL? {
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: identifier)
    }
}
