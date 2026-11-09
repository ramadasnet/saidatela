import Foundation
import Network
import NetworkExtension
import SaidatelaCore

/// Observes the network path to produce the `wifi_connected` (SSID changed) and `vpn_connected` timeline events
/// and to describe the connection in heartbeats. Events are queued in the App Group and flushed by the sync service.
final class NetworkMonitor {
    private let container: SharedContainer
    private let monitor = NWPathMonitor()
    private let queue = DispatchQueue(label: "net.ramadasnet.saidatela.network")
    private let log = CoreLog(category: "Network")
    private var started = false

    /// Latest connection description for the heartbeat.
    private(set) var networkInfo = NetworkInfo(type: "unknown")
    /// Latest VPN description for the heartbeat.
    private(set) var vpnInfo = VpnInfo(active: false)
    private var vpnWasActive = false

    // MARK: - Init

    init(container: SharedContainer) {
        self.container = container
    }

    // MARK: - Lifecycle

    /// Starts observing (idempotent).
    func start() {
        guard !started else { return }
        started = true
        monitor.pathUpdateHandler = { [weak self] path in
            self?.handle(path: path)
        }
        monitor.start(queue: queue)
    }

    // MARK: - Path handling

    /// Classifies the path, detects VPN interfaces and refreshes the SSID.
    private func handle(path: Network.NWPath) {
        let type: String
        if path.status != .satisfied {
            type = "none"
        } else if path.usesInterfaceType(.wifi) {
            type = "wifi"
        } else if path.usesInterfaceType(.cellular) {
            type = "cellular"
        } else if path.usesInterfaceType(.wiredEthernet) {
            type = "wired"
        } else {
            type = "unknown"
        }

        // VPN heuristic: a utun/ipsec tunnel interface in use. The NextDNS DoH profile does not create a tunnel,
        // so it never triggers this event.
        let tunnel = path.availableInterfaces.first { interface in
            interface.type == .other && (interface.name.hasPrefix("utun") || interface.name.hasPrefix("ipsec") || interface.name.hasPrefix("ppp"))
        }
        let vpnActive = path.status == .satisfied && tunnel != nil
        vpnInfo = VpnInfo(active: vpnActive, name: tunnel?.name)
        if vpnActive && !vpnWasActive && container.store.deviceState?.config.privacyMode != true {
            do {
                try container.store.enqueue(event: DeviceEvent(type: .vpnConnected, data: DeviceEventData(name: tunnel?.name ?? "VPN")))
                log.info("VPN connected on \(tunnel?.name ?? "?")")
            } catch {
                log.warning("Could not queue the VPN event: \(error.localizedDescription)")
            }
        }
        vpnWasActive = vpnActive

        if type == "wifi" {
            refreshSSID(type: type)
        } else {
            networkInfo = NetworkInfo(type: type)
        }
    }

    /// Reads the SSID (needs the Access Wi-Fi Information entitlement and location permission) and emits
    /// `wifi_connected` only when it differs from the last reported one.
    private func refreshSSID(type: String) {
        NEHotspotNetwork.fetchCurrent { [weak self] network in
            guard let self = self else { return }
            let ssid = network?.ssid
            self.networkInfo = NetworkInfo(type: type, ssid: ssid)
            guard let ssid = ssid, !ssid.isEmpty else { return }
            if ssid != self.container.store.lastReportedSSID && self.container.store.deviceState?.config.privacyMode != true {
                do {
                    try self.container.store.enqueue(event: DeviceEvent(type: .wifiConnected, data: DeviceEventData(ssid: ssid)))
                    self.container.store.lastReportedSSID = ssid
                    self.log.info("Wi-Fi connected to a new network")
                } catch {
                    self.log.warning("Could not queue the Wi-Fi event: \(error.localizedDescription)")
                }
            }
        }
    }
}
