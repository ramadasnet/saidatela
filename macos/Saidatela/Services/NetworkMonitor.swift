import CoreWLAN
import Foundation
import Network
import SaidatelaCore

/// Observes the network path to produce the `wifi_connected` (SSID changed) and `vpn_connected` timeline events
/// and to describe the connection in heartbeats. Events are queued in the store and flushed by the sync service.
final class NetworkMonitor {
    private let store: SharedStore
    private let monitor = NWPathMonitor()
    private let log = CoreLog(category: "Network")
    private var started = false
    private var vpnWasActive = false

    /// Latest connection description for the heartbeat.
    private(set) var networkInfo = NetworkInfo(type: "unknown")
    /// Latest VPN description for the heartbeat.
    private(set) var vpnInfo = VpnInfo(active: false)

    init(store: SharedStore) {
        self.store = store
    }

    /// Starts observing (idempotent).
    func start() {
        guard !started else { return }
        started = true
        monitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async { self?.handle(path: path) }
        }
        monitor.start(queue: DispatchQueue(label: "net.ramadasnet.saidatela.network"))
    }

    /// Classifies the path, detects VPN tunnels and refreshes the SSID.
    private func handle(path: NWPath) {
        let type: String
        if path.status != .satisfied {
            type = "none"
        } else if path.usesInterfaceType(.wifi) {
            type = "wifi"
        } else if path.usesInterfaceType(.wiredEthernet) {
            type = "wired"
        } else if path.usesInterfaceType(.cellular) {
            type = "cellular"
        } else {
            type = "unknown"
        }
        // VPN heuristic: a utun/ipsec/ppp tunnel in use. The NextDNS DoH setting does not create a tunnel.
        let tunnel = path.availableInterfaces.first { interface in
            interface.type == .other && (interface.name.hasPrefix("utun") || interface.name.hasPrefix("ipsec") || interface.name.hasPrefix("ppp"))
        }
        let vpnActive = path.status == .satisfied && tunnel != nil
        vpnInfo = VpnInfo(active: vpnActive, name: tunnel?.name)
        if vpnActive && !vpnWasActive && store.deviceState?.config.privacyMode != true {
            queue(DeviceEvent(type: .vpnConnected, data: DeviceEventData(name: tunnel?.name ?? "VPN")))
        }
        vpnWasActive = vpnActive
        // CoreWLAN only returns the SSID while the app has location permission.
        let ssid = type == "wifi" ? CWWiFiClient.shared().interface()?.ssid() : nil
        networkInfo = NetworkInfo(type: type, ssid: ssid)
        if let ssid = ssid, !ssid.isEmpty, ssid != store.lastReportedSSID, store.deviceState?.config.privacyMode != true {
            queue(DeviceEvent(type: .wifiConnected, data: DeviceEventData(ssid: ssid)))
            store.lastReportedSSID = ssid
        }
    }

    private func queue(_ event: DeviceEvent) {
        do {
            try store.enqueue(event: event)
            log.info("Queued \(event.type.rawValue)")
        } catch {
            log.warning("Could not queue \(event.type.rawValue): \(error.localizedDescription)")
        }
    }
}
