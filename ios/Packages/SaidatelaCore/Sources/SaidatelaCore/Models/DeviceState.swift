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
    /// Manual block by the guardians: while true and `forceBlockedUntil` is nil or still in the future,
    /// the whole device is blocked (allow_always apps included).
    public var forceBlocked: Bool
    /// When the manual block lifts on its own (the next planned schedule), nil until manually unblocked.
    public var forceBlockedUntil: Date?
    /// Parameters to verify guardian codes offline, nil until a state carrying them was received.
    public var guardianCode: GuardianCodeSettings?
    /// Live time bonus counters of the child (all devices), nil when the child has no bonuses.
    public var bonuses: BonusStatus?

    // MARK: - Init

    public init(revision: String, serverTime: Date, timezone: String, device: DeviceInfo, protection: ProtectionState, restricted: Bool = true, allowance: Allowance, window: TimeWindow?, config: DeviceConfig, commands: [DeviceCommand], allowAllAppsUntil: Date? = nil, forceBlocked: Bool = false, forceBlockedUntil: Date? = nil, guardianCode: GuardianCodeSettings? = nil, bonuses: BonusStatus? = nil) {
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
        self.forceBlocked = forceBlocked
        self.forceBlockedUntil = forceBlockedUntil
        self.guardianCode = guardianCode
        self.bonuses = bonuses
    }

    // MARK: - Codable (tolerant of missing optional collections)

    private enum CodingKeys: String, CodingKey {
        case revision, serverTime, timezone, device, protection, restricted, allowance, window, config, commands, allowAllAppsUntil, forceBlocked, forceBlockedUntil, guardianCode, bonuses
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
        forceBlocked = try c.decodeIfPresent(Bool.self, forKey: .forceBlocked) ?? false
        forceBlockedUntil = try c.decodeIfPresent(Date.self, forKey: .forceBlockedUntil)
        guardianCode = try c.decodeIfPresent(GuardianCodeSettings.self, forKey: .guardianCode)
        bonuses = try c.decodeIfPresent(BonusStatus.self, forKey: .bonuses)
    }

    /// True while the manual block applies at `now`. It lifts offline once `forceBlockedUntil` passes.
    public func isForceBlocked(at now: Date) -> Bool {
        return forceBlocked && (forceBlockedUntil.map { $0 > now } ?? true)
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

/// Guardian code (TOTP) parameters of the device state. `secret` is private: never show or log it.
public struct GuardianCodeSettings: Codable, Equatable, Sendable {
    /// Base64url key without padding.
    public var secret: String
    public var digits: Int
    public var periodSeconds: Int
    public var toleranceSteps: Int

    public init(secret: String, digits: Int = 8, periodSeconds: Int = 60, toleranceSteps: Int = 3) {
        self.secret = secret
        self.digits = digits
        self.periodSeconds = periodSeconds
        self.toleranceSteps = toleranceSteps
    }
}

/// Live time bonus counters, see docs/device-api.md "Time bonuses". The server is authoritative.
public struct BonusStatus: Codable, Equatable, Sendable {
    public var count: Int
    public var period: BonusPeriod
    public var minutes: Int
    public var maxPerDay: Int
    /// First and last local date of the current week (Monday to Sunday) or calendar month.
    public var periodStart: LocalDate
    public var periodEnd: LocalDate
    public var usedInPeriod: Int
    public var usedToday: Int
    /// `max(0, count - usedInPeriod)`.
    public var remaining: Int
    /// `max(0, min(remaining, maxPerDay - usedToday))`.
    public var availableToday: Int
    /// False when the guardians turned off "Ask for more time" while bonuses are on (missing means true).
    public var timeRequests: Bool

    public init(count: Int, period: BonusPeriod, minutes: Int, maxPerDay: Int, periodStart: LocalDate, periodEnd: LocalDate, usedInPeriod: Int, usedToday: Int, remaining: Int, availableToday: Int, timeRequests: Bool = true) {
        self.count = count
        self.period = period
        self.minutes = minutes
        self.maxPerDay = maxPerDay
        self.periodStart = periodStart
        self.periodEnd = periodEnd
        self.usedInPeriod = usedInPeriod
        self.usedToday = usedToday
        self.remaining = remaining
        self.availableToday = availableToday
        self.timeRequests = timeRequests
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        count = try container.decode(Int.self, forKey: .count)
        period = try container.decode(BonusPeriod.self, forKey: .period)
        minutes = try container.decode(Int.self, forKey: .minutes)
        maxPerDay = try container.decode(Int.self, forKey: .maxPerDay)
        periodStart = try container.decode(LocalDate.self, forKey: .periodStart)
        periodEnd = try container.decode(LocalDate.self, forKey: .periodEnd)
        usedInPeriod = try container.decode(Int.self, forKey: .usedInPeriod)
        usedToday = try container.decode(Int.self, forKey: .usedToday)
        remaining = try container.decode(Int.self, forKey: .remaining)
        availableToday = try container.decode(Int.self, forKey: .availableToday)
        timeRequests = try container.decodeIfPresent(Bool.self, forKey: .timeRequests) ?? true
    }

    /// True when a bonus can be used right now.
    public var canUseToday: Bool {
        return availableToday > 0
    }

    /// True when every bonus of the period is used (the child cannot ask for more time either).
    public var periodUsedUp: Bool {
        return remaining <= 0
    }
}

/// Server side view of the protection status.
public struct ProtectionState: Codable, Equatable, Sendable {
    public var active: Bool
    public var disabledAt: Date?
    /// `code` (guardian code entered on the device).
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
