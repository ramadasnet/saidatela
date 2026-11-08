import Foundation
import NetworkExtension
import SaidatelaCore

/// Installs the NextDNS DNS-over-HTTPS setting with `NEDNSSettingsManager`. macOS never enables it automatically:
/// a guardian turns it on once in System Settings > Network > Filters.
/// Requires the `com.apple.developer.networking.networkextension` entitlement with `dns-settings`.
final class NextDnsService {
    enum Status: Equatable {
        case disabled
        case installedNotEnabled(code: String)
        case active(code: String)
        case error(String)
    }

    private let store: SharedStore
    private let manager = NEDNSSettingsManager.shared()
    private let log = CoreLog(category: "NextDNS")

    init(store: SharedStore) {
        self.store = store
    }

    /// Installs or removes the setting so it matches the configuration from the state.
    func apply(_ config: NextDnsConfig?) async {
        guard let config = config, config.isEffective, let code = config.code, let url = config.dohURL else {
            if store.nextDnsInstalledCode != nil { await remove() }
            return
        }
        guard store.nextDnsInstalledCode != code else { return }
        do {
            try await manager.loadFromPreferences()
            let settings = NEDNSOverHTTPSSettings(servers: [])
            settings.serverURL = url
            manager.dnsSettings = settings
            manager.localizedDescription = "Saidatela (NextDNS)"
            try await manager.saveToPreferences()
            store.nextDnsInstalledCode = code
            log.info("NextDNS setting saved")
        } catch {
            log.error("Could not save the NextDNS setting: \(error.localizedDescription)")
        }
    }

    /// Removes the setting.
    func remove() async {
        do {
            try await manager.loadFromPreferences()
            try await manager.removeFromPreferences()
            store.nextDnsInstalledCode = nil
            log.info("NextDNS setting removed")
        } catch {
            log.warning("Could not remove the NextDNS setting: \(error.localizedDescription)")
        }
    }

    /// Current status for the guardian area and the heartbeat.
    func status() async -> Status {
        guard let code = store.nextDnsInstalledCode else { return .disabled }
        do {
            try await manager.loadFromPreferences()
            return manager.isEnabled ? .active(code: code) : .installedNotEnabled(code: code)
        } catch {
            return .error(error.localizedDescription)
        }
    }

    static let enableInstructions = String(localized: "Open System Settings > Network > Filters and turn on \"Saidatela (NextDNS)\".")
}
