import Foundation
import SaidatelaCore

/// Uses the current persisted pause, not the last enforcement tick, when deciding whether quitting is safe.
enum MacLifecycle {
    static func canQuit(isPaired: Bool, server: ProtectionState?, local: LocalProtectionOverride?, now: Date = Date()) -> Bool {
        if !isPaired { return true }
        guard let server = server else { return false }
        return !ProtectionResolver.resolve(server: server, local: local, now: now).active
    }

    /// The root guard reads the console user's preferences rather than its own UserDefaults.
    static func protectionPaused(preferences: [String: Any], now: Date = Date()) throws -> Bool {
        guard let data = preferences[SharedStoreKey.deviceState.rawValue] as? Data else { return false }
        let state = try JSONCoding.decoder.decode(DeviceState.self, from: data)
        let local = try (preferences[SharedStoreKey.localProtection.rawValue] as? Data).map {
            try JSONCoding.decoder.decode(LocalProtectionOverride.self, from: $0)
        }
        return canQuit(isPaired: true, server: state.protection, local: local, now: now)
    }
}
