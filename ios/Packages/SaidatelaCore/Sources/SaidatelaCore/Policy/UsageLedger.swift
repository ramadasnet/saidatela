import Foundation

/// Local running estimate of the screen time used by this device today.
///
/// iOS does not expose exact usage, so the counter is a best effort approximation built from:
/// - DeviceActivity usage thresholds reached during the day (solid lower bounds), and
/// - elapsed time while the Saidatela app itself is in the foreground.
///
/// The two sources live in different domains and are tracked separately: DeviceActivity only counts the
/// parent's "counted" selection while the app's own foreground time is invisible to it. `usedSeconds`
/// (counted + foreground) is the single definition of "used time" and is what the heartbeat reports as
/// `usedSecondsToday`; `countedSeconds` is the subset DeviceActivity can see and is the base for the usage
/// thresholds. `usedSecondsAtSync` and `serverRemainingAtSync` remember the situation when the last state
/// was received so the remaining allowance can be estimated between syncs.
public struct UsageLedger: Codable, Equatable, Sendable {
    /// Family local date the counter refers to.
    public var date: LocalDate
    /// Seconds this device has counted for `date` (counted usage + own foreground time).
    public var usedSeconds: Int
    /// Seconds of that total spent in the Saidatela app itself (never observed by DeviceActivity).
    public var foregroundSeconds: Int
    /// Value of `usedSeconds` when the last server state was received.
    public var usedSecondsAtSync: Int
    /// `allowance.remainingSeconds` of the last server state (nil = unlimited or unknown).
    public var serverRemainingAtSync: Int?
    /// Whether the server value is known for `date` (false right after a local rollover).
    public var hasServerValue: Bool

    /// Usage DeviceActivity can see: the part of `usedSeconds` not spent in the Saidatela app.
    public var countedSeconds: Int {
        return max(0, usedSeconds - foregroundSeconds)
    }

    // MARK: - Init

    public init(date: LocalDate, usedSeconds: Int = 0, foregroundSeconds: Int = 0, usedSecondsAtSync: Int = 0, serverRemainingAtSync: Int? = nil, hasServerValue: Bool = false) {
        self.date = date
        self.usedSeconds = usedSeconds
        self.foregroundSeconds = foregroundSeconds
        self.usedSecondsAtSync = usedSecondsAtSync
        self.serverRemainingAtSync = serverRemainingAtSync
        self.hasServerValue = hasServerValue
    }

    // MARK: - Codable

    private enum CodingKeys: String, CodingKey {
        case date, usedSeconds, foregroundSeconds, usedSecondsAtSync, serverRemainingAtSync, hasServerValue
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        date = try c.decode(LocalDate.self, forKey: .date)
        usedSeconds = try c.decode(Int.self, forKey: .usedSeconds)
        // Ledgers stored before the domain split counted everything in one number: treat it all as counted
        // usage so previously registered thresholds keep their meaning after an app update.
        foregroundSeconds = try c.decodeIfPresent(Int.self, forKey: .foregroundSeconds) ?? 0
        usedSecondsAtSync = try c.decodeIfPresent(Int.self, forKey: .usedSecondsAtSync) ?? 0
        serverRemainingAtSync = try c.decodeIfPresent(Int.self, forKey: .serverRemainingAtSync)
        hasServerValue = try c.decodeIfPresent(Bool.self, forKey: .hasServerValue) ?? false
    }

    // MARK: - Mutations

    /// Returns the ledger rolled over to `date`, resetting the counter when the family day changed.
    public func rolled(to date: LocalDate) -> UsageLedger {
        guard date != self.date else { return self }
        return UsageLedger(date: date)
    }

    /// Adds foreground seconds observed locally (counted usage is untouched: DeviceActivity never sees them).
    public func adding(seconds: Int) -> UsageLedger {
        var copy = self
        let seconds = max(0, seconds)
        copy.usedSeconds += seconds
        copy.foregroundSeconds += seconds
        return copy
    }

    /// Raises the counter to at least `seconds` (a DeviceActivity threshold was reached).
    public func raised(toAtLeast seconds: Int) -> UsageLedger {
        var copy = self
        copy.usedSeconds = max(copy.usedSeconds, seconds)
        return copy
    }

    /// Records the server allowance received for this ledger's date. A response to a request that did not
    /// report the local usage (a bonus) passes `reportedUsage: false` and keeps the last reported anchor.
    public func synced(with allowance: Allowance, reportedUsage: Bool = true) -> UsageLedger {
        var copy = self
        if allowance.date != date {
            copy = UsageLedger(date: allowance.date)
        } else if !reportedUsage {
            copy.serverRemainingAtSync = allowance.remainingSeconds
            copy.hasServerValue = true
            return copy
        }
        copy.usedSecondsAtSync = copy.usedSeconds
        copy.serverRemainingAtSync = allowance.remainingSeconds
        copy.hasServerValue = true
        return copy
    }

    // MARK: - Estimates

    /// Best estimate of the remaining allowance in seconds for the given day rules (nil = unlimited).
    /// Uses the server value (all devices) minus the local usage since that sync; falls back to the
    /// day rules minus the local counter when the server has not resolved this date yet.
    public func estimatedRemainingSeconds(rules: DayRules) -> Int? {
        guard let total = rules.totalAllowanceSeconds else { return nil }
        if hasServerValue, rules.fromServer {
            guard let serverRemaining = serverRemainingAtSync else { return nil }
            let consumedSinceSync = max(0, usedSeconds - usedSecondsAtSync)
            return max(0, serverRemaining - consumedSinceSync)
        }
        return max(0, total - usedSeconds)
    }
}
