import Foundation
import NetworkExtension
import SaidatelaCore

/// Installs the NextDNS DNS-over-HTTPS profile with `NEDNSSettingsManager`. iOS never enables a DNS profile
/// automatically: the user has to turn it on once in Settings > General > VPN & Device Management > DNS.
/// Requires the `com.apple.developer.networking.networkextension` entitlement with `dns-settings`.
final class NextDnsService {
    /// Observable status for the parent area.
    enum Status: Equatable {
        case disabled
        case installedNotEnabled(code: String)
        case active(code: String)
        case error(String)
    }

    private let container: SharedContainer
    private let manager = NEDNSSettingsManager.shared()
    private let log = CoreLog(category: "NextDNS")

    // MARK: - Init

    init(container: SharedContainer) {
        self.container = container
    }

    // MARK: - Sync

    /// Installs or removes the profile so it matches the configuration from the state.
    func apply(_ config: NextDnsConfig?) async {
        let store = container.store
        guard let config = config, config.isEffective, let code = config.code, let url = config.dohURL else {
            if store.nextDnsInstalledCode != nil {
                await remove()
            }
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
            log.info("NextDNS profile saved")
        } catch {
            log.error("Could not save the NextDNS profile: \(error.localizedDescription)")
        }
    }

    /// Removes the profile.
    func remove() async {
        do {
            try await manager.loadFromPreferences()
            try await manager.removeFromPreferences()
            container.store.nextDnsInstalledCode = nil
            log.info("NextDNS profile removed")
        } catch {
            log.warning("Could not remove the NextDNS profile: \(error.localizedDescription)")
        }
    }

    /// Current status for the UI.
    func status() async -> Status {
        guard let code = container.store.nextDnsInstalledCode else { return .disabled }
        do {
            try await manager.loadFromPreferences()
            return manager.isEnabled ? .active(code: code) : .installedNotEnabled(code: code)
        } catch {
            return .error(error.localizedDescription)
        }
    }

    /// NextDNS site, for places where inline markdown links are not interactive (alerts).
    static let affiliateURL = URL(string: "https://nextdns.io/?from=rwtvvhda")!

    /// Instructions shown to the parent.
    static let enableInstructions = String(localized: "Open Settings > General > VPN & Device Management > DNS and select \"Saidatela (NextDNS)\".")
}
