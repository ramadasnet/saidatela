import Foundation

/// Full device state returned by `GET /api/device/state` and `POST /api/device/heartbeat`.
/// The latest copy is persisted in the App Group so enforcement works offline.
public struct DeviceState: Codable, Equatable, Sendable {
    /// Changes whenever the parent edits anything about this child or device.
    public var revision: String
    public var serverTime: Date
    /// IANA timezone name of the family. All local dates and clock times use it.
    public var timezone: String
    public var device: DeviceInfo
    public var protection: ProtectionState
    /// False when the family plan does not cover this device: enforce nothing at all.
    public var restricted: Bool
    /// Effective allowance for today, holiday aware.
    public var allowance: Allowance
    /// Effective allowed window for today, nil means unrestricted.
    public var window: TimeWindow?
    public var config: DeviceConfig
    public var commands: [DeviceCommand]
    /// When set and still in the future, app blocks, schedules and system blocks are not applied.
    /// Daily limits and allowed hours still apply.
    public var allowAllAppsUntil: Date?

    // MARK: - Init

    public init(revision: String, serverTime: Date, timezone: String, device: DeviceInfo, protection: ProtectionState, restricted: Bool = true, allowance: Allowance, window: TimeWindow?, config: DeviceConfig, commands: [DeviceCommand], allowAllAppsUntil: Date? = nil) {
        self.revision = revision
        self.serverTime = serverTime
        self.timezone = timezone
        self.device = device
        self.protection = protection
        self.restricted = restricted
        self.allowance = allowance
        self.window = window
        self.config = config
        self.commands = commands
        self.allowAllAppsUntil = allowAllAppsUntil
    }

    // MARK: - Codable (tolerant of missing optional collections)

    private enum CodingKeys: String, CodingKey {
        case revision, serverTime, timezone, device, protection, restricted, allowance, window, config, commands, allowAllAppsUntil
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        revision = try c.decode(String.self, forKey: .revision)
        serverTime = try c.decode(Date.self, forKey: .serverTime)
        timezone = try c.decode(String.self, forKey: .timezone)
        device = try c.decode(DeviceInfo.self, forKey: .device)
        protection = try c.decode(ProtectionState.self, forKey: .protection)
        restricted = try c.decodeIfPresent(Bool.self, forKey: .restricted) ?? true
        allowance = try c.decode(Allowance.self, forKey: .allowance)
        window = try c.decodeIfPresent(TimeWindow.self, forKey: .window)
        config = try c.decode(DeviceConfig.self, forKey: .config)
        commands = try c.decodeIfPresent([DeviceCommand].self, forKey: .commands) ?? []
        allowAllAppsUntil = try c.decodeIfPresent(Date.self, forKey: .allowAllAppsUntil)
    }

    /// Family timezone, falling back to the device timezone when the identifier is unknown.
    public var familyTimeZone: TimeZone {
        return TimeZone(identifier: timezone) ?? TimeZone.current
    }
}

/// Identity of the device and child as seen by the server.
public struct DeviceInfo: Codable, Equatable, Sendable {
    public var id: String
    public var name: String
    public var platform: String
    public var childId: String
    public var childName: String

    public init(id: String, name: String, platform: String, childId: String, childName: String) {
        self.id = id
        self.name = name
        self.platform = platform
        self.childId = childId
        self.childName = childName
    }
}

/// Server side view of the protection status.
public struct ProtectionState: Codable, Equatable, Sendable {
    public var active: Bool
    public var disabledAt: Date?
    /// `pin` or `code`.
    public var disabledBy: String?
    /// When set, the client re-enables protection at this instant even if offline.
    public var reactivateAt: Date?

    public init(active: Bool, disabledAt: Date? = nil, disabledBy: String? = nil, reactivateAt: Date? = nil) {
        self.active = active
        self.disabledAt = disabledAt
        self.disabledBy = disabledBy
        self.reactivateAt = reactivateAt
    }
}

/// Effective screen time allowance for today across all devices of the child.
public struct Allowance: Codable, Equatable, Sendable {
    public var date: LocalDate
    /// nil means unlimited.
    public var dailyLimitSeconds: Int?
    public var extraSeconds: Int
    /// Total across all devices of the child.
    public var usedSeconds: Int
    /// `max(0, dailyLimitSeconds + extraSeconds - usedSeconds)`, nil when unlimited.
    public var remainingSeconds: Int?
    public var holiday: Bool

    public init(date: LocalDate, dailyLimitSeconds: Int?, extraSeconds: Int, usedSeconds: Int, remainingSeconds: Int?, holiday: Bool) {
        self.date = date
        self.dailyLimitSeconds = dailyLimitSeconds
        self.extraSeconds = extraSeconds
        self.usedSeconds = usedSeconds
        self.remainingSeconds = remainingSeconds
        self.holiday = holiday
    }

    private enum CodingKeys: String, CodingKey {
        case date, dailyLimitSeconds, extraSeconds, usedSeconds, remainingSeconds, holiday
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        date = try c.decode(LocalDate.self, forKey: .date)
        dailyLimitSeconds = try c.decodeIfPresent(Int.self, forKey: .dailyLimitSeconds)
        extraSeconds = try c.decodeIfPresent(Int.self, forKey: .extraSeconds) ?? 0
        usedSeconds = try c.decodeIfPresent(Int.self, forKey: .usedSeconds) ?? 0
        remainingSeconds = try c.decodeIfPresent(Int.self, forKey: .remainingSeconds)
        holiday = try c.decodeIfPresent(Bool.self, forKey: .holiday) ?? false
    }

    /// True when there is no daily limit at all.
    public var isUnlimited: Bool {
        return dailyLimitSeconds == nil
    }
}
