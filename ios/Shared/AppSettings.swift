import Foundation

/// Build time settings injected from `Config/*.xcconfig` through Info.plist keys. Nothing environment specific is
/// hard coded: every value has a conservative fallback used only when the key is missing from the bundle.
struct AppSettings {
    /// Default server origin (overridden at runtime by the `api` query param of the pairing QR).
    let defaultAPIBaseURL: URL
    /// URL scheme of the pairing payload.
    let pairingScheme: String
    /// Heartbeat interval while the app is in the foreground.
    let heartbeatActiveInterval: TimeInterval
    /// Minimum heartbeat interval while idle (background refresh cadence).
    let heartbeatIdleInterval: TimeInterval
    /// Timeout of the one-shot location fix.
    let locationTimeout: TimeInterval
    /// Minimum interval between opportunistic location reports.
    let locationThrottle: TimeInterval
    /// BGAppRefreshTask identifier.
    let backgroundRefreshTaskId: String

    // MARK: - Loading

    /// Reads the settings from the bundle's Info.plist. Extensions only carry the keys they need, so every
    /// lookup falls back to the containing app's Info.plist (same xcconfig values) before the defaults.
    init(bundle: Bundle = .main) {
        let info = AppSettings.info(for: bundle)
        defaultAPIBaseURL = (info["SAIDATELA_API_BASE_URL"] as? String).flatMap { URL(string: $0) } ?? URL(string: "https://saidatela.app")!
        pairingScheme = (info["SAIDATELA_PAIRING_SCHEME"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "saidatela"
        heartbeatActiveInterval = AppSettings.seconds(info["SAIDATELA_HEARTBEAT_ACTIVE_SECONDS"], fallback: 60)
        heartbeatIdleInterval = AppSettings.seconds(info["SAIDATELA_HEARTBEAT_IDLE_SECONDS"], fallback: 900)
        locationTimeout = AppSettings.seconds(info["SAIDATELA_LOCATION_TIMEOUT_SECONDS"], fallback: 20)
        locationThrottle = AppSettings.seconds(info["SAIDATELA_LOCATION_THROTTLE_SECONDS"], fallback: 600)
        backgroundRefreshTaskId = (info["SAIDATELA_BG_REFRESH_TASK_ID"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "net.ramadasnet.saidatela.refresh"
    }

    /// Info.plist values of the bundle with the containing app's values merged in for the missing keys, so
    /// the app and its extensions resolve the very same settings.
    private static func info(for bundle: Bundle) -> [String: Any] {
        var info = bundle.infoDictionary ?? [:]
        if let app = containingAppBundle(of: bundle) {
            for (key, value) in app.infoDictionary ?? [:] where info[key] == nil {
                info[key] = value
            }
        }
        return info
    }

    /// The `.app` bundle embedding an appex (`Foo.app/PlugIns/Bar.appex` -> `Foo.app`), nil for the app itself.
    private static func containingAppBundle(of bundle: Bundle) -> Bundle? {
        var url = bundle.bundleURL
        while url.pathExtension != "app" && url.pathExtension != "xctest" && url.path != "/" {
            url.deleteLastPathComponent()
        }
        guard url.pathExtension == "app" else { return nil }
        return Bundle(url: url)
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
