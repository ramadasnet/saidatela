import Foundation

/// Keys of the values kept in the App Group `UserDefaults`.
public enum SharedStoreKey: String, CaseIterable {
    case apiBaseURL = "chapperone.apiBaseURL"
    case deviceState = "chapperone.deviceState"
    case usageLedger = "chapperone.usageLedger"
    case localProtection = "chapperone.localProtection"
    case pendingEvents = "chapperone.pendingEvents"
    case pendingProtectionReports = "chapperone.pendingProtectionReports"
    case lastReportedSSID = "chapperone.lastReportedSSID"
    case notificationFlags = "chapperone.notificationFlags"
    case parentUnlockRequested = "chapperone.parentUnlockRequested"
    case monitoringPlan = "chapperone.monitoringPlan"
    case authorizationRevoked = "chapperone.authorizationRevoked"
    case lastHeartbeatAt = "chapperone.lastHeartbeatAt"
    case lastLocationReportAt = "chapperone.lastLocationReportAt"
    case lastAppsReportAt = "chapperone.lastAppsReportAt"
    case onboardingCompleted = "chapperone.onboardingCompleted"
    case nextDnsInstalledCode = "chapperone.nextDnsInstalledCode"
    case pushToken = "chapperone.pushToken"
    case selectionPrefix = "chapperone.selection."
}

/// Thin, thread safe wrapper around the App Group `UserDefaults` used by the app and all extensions.
/// Values are stored as JSON so every Codable model can be shared without extra plumbing.
public final class SharedStore: @unchecked Sendable {
    public let defaults: UserDefaults
    private let lock = NSLock()

    // MARK: - Init

    /// Opens the App Group suite, falling back to the standard defaults when the group is unavailable (unit tests).
    public init(suiteName: String?) {
        if let suiteName = suiteName, let suite = UserDefaults(suiteName: suiteName) {
            defaults = suite
        } else {
            defaults = .standard
        }
    }

    /// Store backed by the given defaults (tests).
    public init(defaults: UserDefaults) {
        self.defaults = defaults
    }

    // MARK: - Generic access

    /// Reads and decodes a JSON value.
    public func read<T: Decodable>(_ type: T.Type, forKey key: String) -> T? {
        lock.lock()
        defer { lock.unlock() }
        guard let data = defaults.data(forKey: key) else { return nil }
        return try? JSONCoding.decoder.decode(T.self, from: data)
    }

    /// Encodes and writes a JSON value, removing the key when nil.
    public func write<T: Encodable>(_ value: T?, forKey key: String) {
        lock.lock()
        defer { lock.unlock() }
        guard let value = value, let data = try? JSONCoding.encoder.encode(value) else {
            defaults.removeObject(forKey: key)
            return
        }
        defaults.set(data, forKey: key)
    }

    public func read<T: Decodable>(_ type: T.Type, _ key: SharedStoreKey) -> T? {
        return read(type, forKey: key.rawValue)
    }

    public func write<T: Encodable>(_ value: T?, _ key: SharedStoreKey) {
        write(value, forKey: key.rawValue)
    }

    /// Removes every Chapperone value (unlink).
    public func clearAll() {
        lock.lock()
        defer { lock.unlock() }
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix("chapperone.") {
            defaults.removeObject(forKey: key)
        }
    }

    // MARK: - Typed accessors

    /// Server origin used for all API calls (from the pairing QR), nil means the app default.
    public var apiBaseURL: URL? {
        get { return read(URL.self, .apiBaseURL) }
        set { write(newValue, .apiBaseURL) }
    }

    /// Last device state received from the server.
    public var deviceState: DeviceState? {
        get { return read(DeviceState.self, .deviceState) }
        set { write(newValue, .deviceState) }
    }

    /// Local usage estimate.
    public var usageLedger: UsageLedger? {
        get { return read(UsageLedger.self, .usageLedger) }
        set { write(newValue, .usageLedger) }
    }

    /// Local protection pause.
    public var localProtection: LocalProtectionOverride? {
        get { return read(LocalProtectionOverride.self, .localProtection) }
        set { write(newValue, .localProtection) }
    }

    /// Timeline events waiting to be sent.
    public var pendingEvents: [DeviceEvent] {
        get { return read([DeviceEvent].self, .pendingEvents) ?? [] }
        set { write(newValue.isEmpty ? nil : newValue, .pendingEvents) }
    }

    /// `POST /api/device/protection` calls waiting to be sent.
    public var pendingProtectionReports: [ProtectionRequest] {
        get { return read([ProtectionRequest].self, .pendingProtectionReports) ?? [] }
        set { write(newValue.isEmpty ? nil : newValue, .pendingProtectionReports) }
    }

    /// SSID of the last `wifi_connected` event.
    public var lastReportedSSID: String? {
        get { return read(String.self, .lastReportedSSID) }
        set { write(newValue, .lastReportedSSID) }
    }

    /// Notifications already shown today.
    public var notificationFlags: NotificationFlags? {
        get { return read(NotificationFlags.self, .notificationFlags) }
        set { write(newValue, .notificationFlags) }
    }

    /// Set by the ShieldAction extension when the parent taps "Parent unlock" on a shield.
    public var parentUnlockRequested: Bool {
        get { return read(Bool.self, .parentUnlockRequested) ?? false }
        set { write(newValue ? true : nil, .parentUnlockRequested) }
    }

    /// Thresholds currently registered with DeviceActivity (so the monitor can map events back to usage).
    public var monitoringThresholds: [UsageThreshold]? {
        get { return read([StoredThreshold].self, .monitoringPlan)?.map { UsageThreshold(name: $0.name, seconds: $0.seconds) } }
        set { write(newValue?.map { StoredThreshold(name: $0.name, seconds: $0.seconds) }, .monitoringPlan) }
    }

    /// True when Screen Time authorization was found revoked.
    public var authorizationRevoked: Bool {
        get { return read(Bool.self, .authorizationRevoked) ?? false }
        set { write(newValue ? true : nil, .authorizationRevoked) }
    }

    public var lastHeartbeatAt: Date? {
        get { return read(Date.self, .lastHeartbeatAt) }
        set { write(newValue, .lastHeartbeatAt) }
    }

    public var lastLocationReportAt: Date? {
        get { return read(Date.self, .lastLocationReportAt) }
        set { write(newValue, .lastLocationReportAt) }
    }

    public var lastAppsReportAt: Date? {
        get { return read(Date.self, .lastAppsReportAt) }
        set { write(newValue, .lastAppsReportAt) }
    }

    /// True once the permissions / PIN steps after pairing were completed or skipped.
    public var onboardingCompleted: Bool {
        get { return read(Bool.self, .onboardingCompleted) ?? false }
        set { write(newValue ? true : nil, .onboardingCompleted) }
    }

    /// NextDNS code currently installed in the DNS settings, nil when none.
    public var nextDnsInstalledCode: String? {
        get { return read(String.self, .nextDnsInstalledCode) }
        set { write(newValue, .nextDnsInstalledCode) }
    }

    /// Last FCM registration token handed to the server.
    public var pushToken: String? {
        get { return read(String.self, .pushToken) }
        set { write(newValue, .pushToken) }
    }

    // MARK: - Selections (opaque data, encoded FamilyActivitySelection)

    /// Raw encoded selection for a key.
    public func selectionData(for key: SelectionKey) -> Data? {
        lock.lock()
        defer { lock.unlock() }
        return defaults.data(forKey: SharedStoreKey.selectionPrefix.rawValue + key.storageKey)
    }

    /// Stores (or removes when nil) the raw encoded selection for a key.
    public func setSelectionData(_ data: Data?, for key: SelectionKey) {
        lock.lock()
        defer { lock.unlock() }
        let fullKey = SharedStoreKey.selectionPrefix.rawValue + key.storageKey
        if let data = data {
            defaults.set(data, forKey: fullKey)
        } else {
            defaults.removeObject(forKey: fullKey)
        }
    }

    // MARK: - Queues

    /// Appends a timeline event to the offline queue.
    public func enqueue(event: DeviceEvent) {
        var events = pendingEvents
        events.append(event)
        pendingEvents = events
    }

    /// Appends a protection report to the offline queue.
    public func enqueue(protectionReport: ProtectionRequest) {
        lock.lock()
        defer { lock.unlock() }
        var reports = readLocked([ProtectionRequest].self, .pendingProtectionReports) ?? []
        reports.append(protectionReport)
        writeLocked(reports, .pendingProtectionReports)
    }

    /// Removes the report at the head of the offline queue when it is still the report that was sent.
    @discardableResult
    public func dequeue(protectionReport: ProtectionRequest) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        var reports = readLocked([ProtectionRequest].self, .pendingProtectionReports) ?? []
        guard reports.first == protectionReport else { return false }
        reports.removeFirst()
        writeLocked(reports.isEmpty ? nil : reports, .pendingProtectionReports)
        return true
    }

    /// Reads a value while the store lock is already held.
    private func readLocked<T: Decodable>(_ type: T.Type, _ key: SharedStoreKey) -> T? {
        guard let data = defaults.data(forKey: key.rawValue) else { return nil }
        return try? JSONCoding.decoder.decode(T.self, from: data)
    }

    /// Writes a value while the store lock is already held.
    private func writeLocked<T: Encodable>(_ value: T?, _ key: SharedStoreKey) {
        guard let value = value, let data = try? JSONCoding.encoder.encode(value) else {
            defaults.removeObject(forKey: key.rawValue)
            return
        }
        defaults.set(data, forKey: key.rawValue)
    }
}

/// Codable mirror of `UsageThreshold` for storage.
private struct StoredThreshold: Codable {
    let name: String
    let seconds: Int
}
