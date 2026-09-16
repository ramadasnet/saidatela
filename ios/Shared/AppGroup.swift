import Foundation

/// Identifiers shared by the app and its extensions. The App Group id doubles as the Keychain access group so no
/// team prefix is needed (iOS accepts app group identifiers in `kSecAttrAccessGroup`).
enum AppGroup {
    /// App Group container shared by all targets.
    static let identifier = "group.net.ramadasnet.chapperone"
    /// Keychain access group (same as the App Group).
    static let keychainAccessGroup = identifier
    /// Keychain service name.
    static let keychainService = "net.ramadasnet.chapperone"
    /// Custom URL scheme handled by the app (`chapperone://pair?...`).
    static let urlScheme = "chapperone"
    /// Bundle id of the main app, used by extensions to build deep links.
    static let appBundleId = "net.ramadasnet.chapperone"
}
