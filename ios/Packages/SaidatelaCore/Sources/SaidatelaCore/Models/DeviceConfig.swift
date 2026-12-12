import Foundation

/// Full weekly configuration of the child, so the client can enforce offline across midnight.
public struct DeviceConfig: Codable, Equatable, Sendable {
    /// Disables automatic location collection and non-critical timeline events when enabled.
    public var privacyMode: Bool
    public var autoLocation: Bool
    /// Daily limit in minutes per weekday, a nil value means unlimited.
    public var dailyLimitMinutes: [Weekday: Int?]
    /// Allowed window per weekday, a nil value means unrestricted.
    public var windows: [Weekday: TimeWindow?]
    public var holiday: HolidayConfig?
    /// Only apps with a non default policy.
    public var apps: [AppPolicyEntry]
    public var system: SystemConfig
    public var nextDns: NextDnsConfig?
    public var schedules: [Schedule]
    public var locationSchedules: [LocationSchedule]
    /// Server-configured choices displayed by the extra-time request control.
    public var extraTimePresets: [Int]
    /// Self-service time bonuses configured by the guardians, nil when the child has none.
    public var bonuses: BonusConfig?

    // MARK: - Init

    public init(privacyMode: Bool = false, autoLocation: Bool = false, dailyLimitMinutes: [Weekday: Int?] = [:], windows: [Weekday: TimeWindow?] = [:], holiday: HolidayConfig? = nil, apps: [AppPolicyEntry] = [], system: SystemConfig = SystemConfig(), nextDns: NextDnsConfig? = nil, schedules: [Schedule] = [], extraTimePresets: [Int] = [], bonuses: BonusConfig? = nil, locationSchedules: [LocationSchedule] = []) {
        self.privacyMode = privacyMode
        self.autoLocation = autoLocation
        self.dailyLimitMinutes = dailyLimitMinutes
        self.windows = windows
        self.holiday = holiday
        self.apps = apps
        self.system = system
        self.nextDns = nextDns
        self.schedules = schedules
        self.locationSchedules = locationSchedules
        self.extraTimePresets = extraTimePresets
        self.bonuses = bonuses
    }

    // MARK: - Codable

    private enum CodingKeys: String, CodingKey {
        case privacyMode, autoLocation, dailyLimitMinutes, windows, holiday, apps, system, nextDns, schedules, extraTimePresets, bonuses, locationSchedules
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        privacyMode = try c.decodeIfPresent(Bool.self, forKey: .privacyMode) ?? false
        autoLocation = try c.decodeIfPresent(Bool.self, forKey: .autoLocation) ?? false
        // Weekday keyed dictionaries are decoded through String keys so unknown keys are ignored instead of failing.
        let rawLimits = try c.decodeIfPresent([String: Int?].self, forKey: .dailyLimitMinutes) ?? [:]
        var limits: [Weekday: Int?] = [:]
        for (key, value) in rawLimits {
            if let day = Weekday(rawValue: key) { limits[day] = value }
        }
        dailyLimitMinutes = limits

        let rawWindows = try c.decodeIfPresent([String: TimeWindow?].self, forKey: .windows) ?? [:]
        var windows: [Weekday: TimeWindow?] = [:]
        for (key, value) in rawWindows {
            if let day = Weekday(rawValue: key) { windows[day] = value }
        }
        self.windows = windows

        holiday = try c.decodeIfPresent(HolidayConfig.self, forKey: .holiday)
        apps = try c.decodeIfPresent([AppPolicyEntry].self, forKey: .apps) ?? []
        system = try c.decodeIfPresent(SystemConfig.self, forKey: .system) ?? SystemConfig()
        nextDns = try c.decodeIfPresent(NextDnsConfig.self, forKey: .nextDns)
        schedules = try c.decodeIfPresent([Schedule].self, forKey: .schedules) ?? []
        locationSchedules = try c.decodeIfPresent([LocationSchedule].self, forKey: .locationSchedules) ?? []
        extraTimePresets = try c.decodeIfPresent([Int].self, forKey: .extraTimePresets) ?? []
        bonuses = try c.decodeIfPresent(BonusConfig.self, forKey: .bonuses)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(privacyMode, forKey: .privacyMode)
        try c.encode(autoLocation, forKey: .autoLocation)
        var limits: [String: Int?] = [:]
        for (day, value) in dailyLimitMinutes { limits[day.rawValue] = value }
        try c.encode(limits, forKey: .dailyLimitMinutes)
        var windows: [String: TimeWindow?] = [:]
        for (day, value) in self.windows { windows[day.rawValue] = value }
        try c.encode(windows, forKey: .windows)
        try c.encodeIfPresent(holiday, forKey: .holiday)
        try c.encode(apps, forKey: .apps)
        try c.encode(system, forKey: .system)
        try c.encodeIfPresent(nextDns, forKey: .nextDns)
        try c.encode(schedules, forKey: .schedules)
        try c.encode(locationSchedules, forKey: .locationSchedules)
        try c.encode(extraTimePresets, forKey: .extraTimePresets)
        try c.encodeIfPresent(bonuses, forKey: .bonuses)
    }

    // MARK: - Lookups

    /// Daily limit in seconds for a weekday (nil = unlimited). Missing weekdays are treated as unlimited.
    public func dailyLimitSeconds(for day: Weekday) -> Int? {
        guard let minutes = dailyLimitMinutes[day] ?? nil else { return nil }
        return minutes * 60
    }

    /// Allowed window for a weekday (nil = unrestricted).
    public func window(for day: Weekday) -> TimeWindow? {
        return windows[day] ?? nil
    }

    /// Schedules whose id matches.
    public func schedule(withId id: String) -> Schedule? {
        return schedules.first { $0.id == id }
    }

    /// Whether the store must be blocked.
    public var storeBlocked: Bool {
        return system.storeBlocked
    }
}

/// Holiday mode: different allowance and window between two dates (inclusive).
public struct HolidayConfig: Codable, Equatable, Sendable {
    public var enabled: Bool
    public var startDate: LocalDate?
    public var endDate: LocalDate?
    /// nil means unlimited during the holiday.
    public var dailyLimitMinutes: Int?
    /// nil means unrestricted during the holiday.
    public var window: TimeWindow?

    public init(enabled: Bool, startDate: LocalDate? = nil, endDate: LocalDate? = nil, dailyLimitMinutes: Int? = nil, window: TimeWindow? = nil) {
        self.enabled = enabled
        self.startDate = startDate
        self.endDate = endDate
        self.dailyLimitMinutes = dailyLimitMinutes
        self.window = window
    }

    /// True when holiday mode applies on the given local date.
    public func isActive(on date: LocalDate) -> Bool {
        guard enabled, let start = startDate, let end = endDate else { return false }
        return date >= start && date <= end
    }
}

/// Period over which time bonuses are counted. Unknown periods decode as `.unknown`.
public enum BonusPeriod: String, Codable, Equatable, Sendable {
    case week
    case month
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = BonusPeriod(rawValue: raw) ?? .unknown
    }
}

/// Time bonuses: `count` bonuses per `period`, each adding `minutes` of extra time, at most `maxPerDay` per day.
public struct BonusConfig: Codable, Equatable, Sendable {
    public var count: Int
    public var period: BonusPeriod
    public var minutes: Int
    public var maxPerDay: Int
    /// False when the guardians turned off "Ask for more time" while bonuses are on.
    public var timeRequests: Bool

    public init(count: Int, period: BonusPeriod, minutes: Int, maxPerDay: Int, timeRequests: Bool = true) {
        self.count = count
        self.period = period
        self.minutes = minutes
        self.maxPerDay = maxPerDay
        self.timeRequests = timeRequests
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        count = try container.decode(Int.self, forKey: .count)
        period = try container.decode(BonusPeriod.self, forKey: .period)
        minutes = try container.decode(Int.self, forKey: .minutes)
        maxPerDay = try container.decode(Int.self, forKey: .maxPerDay)
        // Missing on older servers and cached states: requests stay enabled.
        timeRequests = try container.decodeIfPresent(Bool.self, forKey: .timeRequests) ?? true
    }
}

/// Per app policy. Unknown policies decode as `.unknown` and are ignored.
public enum AppPolicy: String, Codable, Equatable, Sendable {
    case allowAlways = "allow_always"
    case block
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = AppPolicy(rawValue: raw) ?? .unknown
    }
}

/// An app with a non default policy (`appId` is a bundle id when known, informational only on iOS).
public struct AppPolicyEntry: Codable, Equatable, Sendable {
    public var appId: String
    public var policy: AppPolicy

    public init(appId: String, policy: AppPolicy) {
        self.appId = appId
        self.policy = policy
    }
}

/// System app blocks. `settingsBlocked` is unsupported on iOS and reported as such.
public struct SystemConfig: Codable, Equatable, Sendable {
    public var settingsBlocked: Bool
    public var storeBlocked: Bool

    public init(settingsBlocked: Bool = false, storeBlocked: Bool = false) {
        self.settingsBlocked = settingsBlocked
        self.storeBlocked = storeBlocked
    }

    private enum CodingKeys: String, CodingKey {
        case settingsBlocked, storeBlocked
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        settingsBlocked = try c.decodeIfPresent(Bool.self, forKey: .settingsBlocked) ?? false
        storeBlocked = try c.decodeIfPresent(Bool.self, forKey: .storeBlocked) ?? false
    }
}

/// NextDNS integration: DoH endpoint `https://dns.nextdns.io/<code>`.
public struct NextDnsConfig: Codable, Equatable, Sendable {
    public var enabled: Bool
    public var code: String?

    public init(enabled: Bool, code: String? = nil) {
        self.enabled = enabled
        self.code = code
    }

    /// True when a DNS override must be installed.
    public var isEffective: Bool {
        guard enabled, let code = code?.trimmingCharacters(in: .whitespacesAndNewlines), !code.isEmpty else { return false }
        return true
    }

    /// DNS over HTTPS server URL for the configured code.
    public var dohURL: URL? {
        guard isEffective, let code = code else { return nil }
        return URL(string: "https://dns.nextdns.io/\(code)")
    }
}

/// Schedule action.
public enum ScheduleAction: String, Codable, Equatable, Sendable {
    case allowOnly = "allow_only"
    case blockAll = "block_all"
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = ScheduleAction(rawValue: raw) ?? .unknown
    }
}

/// A recurring schedule (days of week + start/end clock time + action).
public struct Schedule: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var days: [Weekday]
    public var start: ClockTime
    public var end: ClockTime
    public var action: ScheduleAction
    /// App ids for `allow_only`; informational on iOS, tokens are picked on the device.
    public var apps: [String]

    public init(id: String, name: String, days: [Weekday], start: ClockTime, end: ClockTime, action: ScheduleAction, apps: [String] = []) {
        self.id = id
        self.name = name
        self.days = days
        self.start = start
        self.end = end
        self.action = action
        self.apps = apps
    }

    private enum CodingKeys: String, CodingKey {
        case id, name, days, start, end, action, apps
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
        // Unknown weekday strings are dropped instead of failing the whole state.
        let rawDays = try c.decodeIfPresent([String].self, forKey: .days) ?? []
        days = rawDays.compactMap { Weekday(rawValue: $0) }
        start = try c.decode(ClockTime.self, forKey: .start)
        end = try c.decode(ClockTime.self, forKey: .end)
        action = try c.decode(ScheduleAction.self, forKey: .action)
        apps = try c.decodeIfPresent([String].self, forKey: .apps) ?? []
    }

    /// The clock range of the schedule as a window.
    public var window: TimeWindow {
        return TimeWindow(start: start, end: end)
    }

    /// True when the schedule applies at the given weekday and time of day.
    public func isActive(weekday: Weekday, secondsSinceMidnight: Int) -> Bool {
        return days.contains(weekday) && window.contains(secondsSinceMidnight: secondsSinceMidnight)
    }
}

/// Command type sent by the server. Unknown types decode as `.unknown` and are acked as failed.
public enum CommandType: String, Codable, Equatable, Sendable {
    case locate
    case sync
    case extraTime = "extra_time"
    case reactivate
    case unknown

    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = CommandType(rawValue: raw) ?? .unknown
    }
}

/// Command payload. Only `minutes` (extra_time) is currently defined.
public struct CommandPayload: Codable, Equatable, Sendable {
    public var minutes: Int?

    public init(minutes: Int? = nil) {
        self.minutes = minutes
    }
}

/// A pending command for this device.
public struct DeviceCommand: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var type: CommandType
    public var payload: CommandPayload
    public var createdAt: Date

    public init(id: String, type: CommandType, payload: CommandPayload = CommandPayload(), createdAt: Date) {
        self.id = id
        self.type = type
        self.payload = payload
        self.createdAt = createdAt
    }

    private enum CodingKeys: String, CodingKey {
        case id, type, payload, createdAt
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        type = try c.decode(CommandType.self, forKey: .type)
        payload = try c.decodeIfPresent(CommandPayload.self, forKey: .payload) ?? CommandPayload()
        createdAt = try c.decodeIfPresent(Date.self, forKey: .createdAt) ?? Date()
    }
}
