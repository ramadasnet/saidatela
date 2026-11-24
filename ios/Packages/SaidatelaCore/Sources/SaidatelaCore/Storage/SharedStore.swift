import Foundation

/// Keys of the values kept in the App Group `UserDefaults`.
public enum SharedStoreKey: String, CaseIterable {
    case apiBaseURL = "saidatela.apiBaseURL"
    case deviceState = "saidatela.deviceState"
    case usageLedger = "saidatela.usageLedger"
    case localProtection = "saidatela.localProtection"
    case guardianCodeLastCounter = "saidatela.guardianCodeLastCounter"
    case pendingEvents = "saidatela.pendingEvents"
    case pendingProtectionReports = "saidatela.pendingProtectionReports"
    case lastReportedSSID = "saidatela.lastReportedSSID"
    case notificationFlags = "saidatela.notificationFlags"
    case parentUnlockRequested = "saidatela.parentUnlockRequested"
    case blockEncountered = "saidatela.blockEncountered"
    case monitoringPlan = "saidatela.monitoringPlan"
    case authorizationRevoked = "saidatela.authorizationRevoked"
    case lastHeartbeatAt = "saidatela.lastHeartbeatAt"
    case lastLocationReportAt = "saidatela.lastLocationReportAt"
    case lastAutoLocation = "saidatela.lastAutoLocation"
    case enforcementLocation = "saidatela.enforcementLocation"
    case lastAppsReportAt = "saidatela.lastAppsReportAt"
    case onboardingCompleted = "saidatela.onboardingCompleted"
    case nextDnsInstalledCode = "saidatela.nextDnsInstalledCode"
    case pushToken = "saidatela.pushToken"
    case handledCommands = "saidatela.handledCommands"
    case selectionPrefix = "saidatela.selection."
}

/// Thin, thread safe wrapper around the App Group `UserDefaults` used by the app and all extensions.
/// Values are stored as JSON so every Codable model can be shared without extra plumbing. The offline
/// queues live in coordinated files when the App Group container is available (see `CoordinatedFile`):
/// the app and the extensions all enqueue, so their read-modify-write must be serialized across processes.
public final class SharedStore: @unchecked Sendable {
    public let defaults: UserDefaults
    /// Directory holding the coordinated queue files (App Group container), nil falls back to `UserDefaults`
    /// with the in process lock (unit tests).
    public let queueDirectory: URL?
    private let eventsFile: CoordinatedFile<[DeviceEvent]>?
    private let protectionFile: CoordinatedFile<[ProtectionRequest]>?
    private let lock = NSLock()

    // MARK: - Init

    /// Opens the App Group suite, falling back to the standard defaults when the group is unavailable (unit tests).
    public init(suiteName: String?, queueDirectory: URL? = nil) {
        if let suiteName = suiteName, let suite = UserDefaults(suiteName: suiteName) {
            defaults = suite
        } else {
            defaults = .standard
        }
        self.queueDirectory = queueDirectory
        self.eventsFile = queueDirectory.map { CoordinatedFile<[DeviceEvent]>(url: $0.appendingPathComponent("saidatela.pendingEvents.json")) }
        self.protectionFile = queueDirectory.map { CoordinatedFile<[ProtectionRequest]>(url: $0.appendingPathComponent("saidatela.pendingProtectionReports.json")) }
    }

    /// Store backed by the given defaults (tests).
    public init(defaults: UserDefaults) {
        self.defaults = defaults
        self.queueDirectory = nil
        self.eventsFile = nil
        self.protectionFile = nil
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

    /// Removes every Saidatela value (unlink), including the coordinated queue files.
    public func clearAll() {
        lock.lock()
        defer { lock.unlock() }
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix("saidatela.") {
            defaults.removeObject(forKey: key)
        }
        try? eventsFile?.write(nil)
        try? protectionFile?.write(nil)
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

    /// Counter of the last accepted guardian code: a code is only accepted for a newer counter (no replay).
    public var guardianCodeLastCounter: Int64? {
        get { return read(Int64.self, .guardianCodeLastCounter) }
        set { write(newValue, .guardianCodeLastCounter) }
    }

    /// Timeline events waiting to be sent.
    public var pendingEvents: [DeviceEvent] {
        get {
            if let file = eventsFile { return (try? file.read()) ?? [] }
            return read([DeviceEvent].self, .pendingEvents) ?? []
        }
        set {
            if let file = eventsFile {
                try? file.write(newValue.isEmpty ? nil : newValue)
                return
            }
            write(newValue.isEmpty ? nil : newValue, .pendingEvents)
        }
    }

    /// `POST /api/device/protection` calls waiting to be sent.
    public var pendingProtectionReports: [ProtectionRequest] {
        get {
            if let file = protectionFile { return (try? file.read()) ?? [] }
            return read([ProtectionRequest].self, .pendingProtectionReports) ?? []
        }
        set {
            if let file = protectionFile {
                try? file.write(newValue.isEmpty ? nil : newValue)
                return
            }
            write(newValue.isEmpty ? nil : newValue, .pendingProtectionReports)
        }
    }

    /// `429` backoff deadline for a request path, shared across processes so the app and the monitor
    /// extension honor the same server limit.
    public func rateLimitDeadline(for path: String) -> Date? {
        return read(Date.self, forKey: "saidatela.rateLimit.\(path)")
    }

    /// Persists a `429` backoff deadline for a request path (nil clears it once elapsed).
    public func setRateLimitDeadline(_ deadline: Date?, for path: String) {
        write(deadline, forKey: "saidatela.rateLimit.\(path)")
    }

    /// Drops every persisted backoff deadline (unlink).
    public func clearRateLimitDeadlines() {
        lock.lock()
        defer { lock.unlock() }
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix("saidatela.rateLimit.") {
            defaults.removeObject(forKey: key)
        }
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

    /// Set by the ShieldAction extension when the parent taps "Guardian unlock" on a shield.
    public var parentUnlockRequested: Bool {
        get { return read(Bool.self, .parentUnlockRequested) ?? false }
        set { write(newValue ? true : nil, .parentUnlockRequested) }
    }

    /// Set by the ShieldAction extension whenever a shield button was pressed (the child just hit a blocked
    /// app): the in-app blocked screen, with its "Guardian area" button, must be shown on the next app open.
    public var blockEncountered: Bool {
        get { return read(Bool.self, .blockEncountered) ?? false }
        set { write(newValue ? true : nil, .blockEncountered) }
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

    /// Last automatic location accepted by the server-side contract guard.
    public var lastAutoLocation: AutoLocationFix? {
        get { return read(AutoLocationFix.self, .lastAutoLocation) }
        set { write(newValue, .lastAutoLocation) }
    }

    public var enforcementLocation: LocationFix? {
        get { return read(LocationFix.self, .enforcementLocation) }
        set { write(newValue, .enforcementLocation) }
    }

    public var lastAppsReportAt: Date? {
        get { return read(Date.self, .lastAppsReportAt) }
        set { write(newValue, .lastAppsReportAt) }
    }

    /// True once the steps after pairing (permissions, NextDNS) were completed or skipped.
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

    /// Appends a timeline event to the offline queue (atomically, across processes). Throws when the
    /// existing queue cannot be read or the new one cannot be written, so the caller does not treat a
    /// lost append as stored.
    public func enqueue(event: DeviceEvent) throws {
        if let file = eventsFile {
            try file.mutate { events in
                events = (events ?? []) + [event]
            }
            return
        }
        lock.lock()
        defer { lock.unlock() }
        var events = readLocked([DeviceEvent].self, .pendingEvents) ?? []
        events.append(event)
        writeLocked(events, .pendingEvents)
    }

    /// Appends a protection report to the offline queue (atomically, across processes).
    public func enqueue(protectionReport: ProtectionRequest) throws {
        if let file = protectionFile {
            try file.mutate { reports in
                reports = (reports ?? []) + [protectionReport]
            }
            return
        }
        lock.lock()
        defer { lock.unlock() }
        var reports = readLocked([ProtectionRequest].self, .pendingProtectionReports) ?? []
        reports.append(protectionReport)
        writeLocked(reports, .pendingProtectionReports)
    }

    /// Removes exactly the events with the given ids (atomically, across processes). Events enqueued
    /// concurrently keep their own ids and survive the removal.
    public func removeEvents(withIds ids: Set<UUID>) throws {
        if let file = eventsFile {
            try file.mutate { events in
                let remaining = events?.filter { !ids.contains($0.id) }
                events = (remaining?.isEmpty == true) ? nil : remaining
            }
            return
        }
        lock.lock()
        defer { lock.unlock() }
        let remaining = (readLocked([DeviceEvent].self, .pendingEvents) ?? []).filter { !ids.contains($0.id) }
        writeLocked(remaining.isEmpty ? nil : remaining, .pendingEvents)
    }

    /// Removes the report at the head of the offline queue when it is still the report that was sent.
    @discardableResult
    public func dequeue(protectionReport: ProtectionRequest) throws -> Bool {
        if let file = protectionFile {
            return try file.mutate { reports in
                guard reports?.first == protectionReport else { return false }
                reports?.removeFirst()
                if reports?.isEmpty == true { reports = nil }
                return true
            }
        }
        lock.lock()
        defer { lock.unlock() }
        var reports = readLocked([ProtectionRequest].self, .pendingProtectionReports) ?? []
        guard reports.first == protectionReport else { return false }
        reports.removeFirst()
        writeLocked(reports.isEmpty ? nil : reports, .pendingProtectionReports)
        return true
    }

    // MARK: - Commands

    /// Command ids whose side effects already ran (the server repeats a command until its ack lands).
    public var handledCommandIds: [String] {
        get { return read([String].self, .handledCommands) ?? [] }
        set { write(newValue.isEmpty ? nil : newValue, .handledCommands) }
    }

    /// Marks a command as handled. Returns false when its side effects already ran (duplicate delivery),
    /// so repeated commands (a failing ack, a re-sent state) never duplicate notifications.
    @discardableResult
    public func markCommandHandled(_ id: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        var handled = readLocked([String].self, .handledCommands) ?? []
        guard !handled.contains(id) else { return false }
        handled.append(id)
        writeLocked(Array(handled.suffix(100)), .handledCommands)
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
