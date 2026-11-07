import AppKit
import Foundation
import IOKit.ps

/// Build time settings injected from `Config/*.xcconfig` through Info.plist keys. Nothing environment specific is
/// hard coded: every value has a conservative fallback used only when the key is missing from the bundle.
struct AppSettings {
    /// Default server origin (overridden at runtime by the `api` query param of the pairing link).
    let defaultAPIBaseURL: URL
    /// URL scheme of the pairing link.
    let pairingScheme: String
    /// Heartbeat interval.
    let heartbeatInterval: TimeInterval
    /// Seconds without input after which the foreground app stops counting.
    let idleThreshold: TimeInterval
    /// Timeout of the one-shot location fix.
    let locationTimeout: TimeInterval
    /// Minimum interval between opportunistic location reports.
    let locationThrottle: TimeInterval

    init(bundle: Bundle = .main) {
        let info = bundle.infoDictionary ?? [:]
        defaultAPIBaseURL = (info["SDT_API_BASE_URL"] as? String).flatMap { URL(string: $0) } ?? URL(string: "https://saidatela.app")!
        pairingScheme = (info["SDT_PAIRING_SCHEME"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "saidatela"
        heartbeatInterval = AppSettings.seconds(info["SDT_HEARTBEAT_SECONDS"], fallback: 60)
        idleThreshold = AppSettings.seconds(info["SDT_IDLE_SECONDS"], fallback: 120)
        locationTimeout = AppSettings.seconds(info["SDT_LOCATION_TIMEOUT_SECONDS"], fallback: 20)
        locationThrottle = AppSettings.seconds(info["SDT_LOCATION_THROTTLE_SECONDS"], fallback: 600)
    }

    /// Parses a numeric Info.plist value (string or number).
    private static func seconds(_ value: Any?, fallback: TimeInterval) -> TimeInterval {
        if let number = value as? NSNumber { return number.doubleValue }
        if let string = value as? String, let parsed = Double(string.trimmingCharacters(in: .whitespaces)), parsed > 0 { return parsed }
        return fallback
    }

    /// App marketing version.
    static var appVersion: String {
        return Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.0.0"
    }
}

/// Static and dynamic facts about this Mac for pairing and heartbeats.
enum DeviceInfoProvider {
    /// User visible computer name (e.g. "Lucas' MacBook Air").
    static var name: String {
        return Host.current().localizedName ?? "Mac"
    }

    /// Hardware model identifier (e.g. "Mac15,12").
    static var model: String {
        var size = 0
        sysctlbyname("hw.model", nil, &size, nil, 0)
        guard size > 0 else { return "Mac" }
        var buffer = [CChar](repeating: 0, count: size)
        sysctlbyname("hw.model", &buffer, &size, nil, 0)
        return "Apple \(String(cString: buffer))"
    }

    /// macOS version string.
    static var osVersion: String {
        let version = ProcessInfo.processInfo.operatingSystemVersion
        return "\(version.majorVersion).\(version.minorVersion).\(version.patchVersion)"
    }

    /// Battery percentage 0-100 on laptops, nil on desktops.
    static var batteryLevel: Int? {
        guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(), let sources = IOPSCopyPowerSourcesList(info)?.takeRetainedValue() as? [CFTypeRef] else { return nil }
        for source in sources {
            guard let description = IOPSGetPowerSourceDescription(info, source)?.takeUnretainedValue() as? [String: Any] else { continue }
            guard description[kIOPSTypeKey] as? String == kIOPSInternalBatteryType else { continue }
            if let current = description[kIOPSCurrentCapacityKey] as? Int, let max = description[kIOPSMaxCapacityKey] as? Int, max > 0 {
                return Int((Double(current) / Double(max) * 100).rounded())
            }
        }
        return nil
    }

    /// Whether the logged in user belongs to the `admin` group. Administrators can remove the app and the guard,
    /// so like on Windows their sessions are not restricted and the heartbeat reports `standard_account`.
    static var isAdministrator: Bool {
        guard let group = getgrnam("admin") else { return false }
        let adminId = group.pointee.gr_gid
        var count: Int32 = 64
        var groups = [Int32](repeating: 0, count: Int(count))
        guard getgrouplist(NSUserName(), Int32(bitPattern: getgid()), &groups, &count) != -1 else { return false }
        return groups.prefix(Int(count)).contains(Int32(bitPattern: adminId))
    }
}
