import Foundation

/// Local running estimate of the screen time used by this device today.
///
/// iOS does not expose exact usage, so the counter is a best effort approximation built from:
/// - DeviceActivity usage thresholds reached during the day (solid lower bounds), and
/// - elapsed time while the Chapperone app itself is in the foreground.
///
/// `usedSeconds` is what the heartbeat reports as `usedSecondsToday`. `usedSecondsAtSync` and `serverRemainingAtSync`
/// remember the situation when the last state was received so the remaining allowance can be estimated between syncs.
public struct UsageLedger: Codable, Equatable, Sendable {
    /// Family local date the counter refers to.
    public var date: LocalDate
    /// Seconds this device has counted for `date`.
    public var usedSeconds: Int
    /// Value of `usedSeconds` when the last server state was received.
    public var usedSecondsAtSync: Int
    /// `allowance.remainingSeconds` of the last server state (nil = unlimited or unknown).
    public var serverRemainingAtSync: Int?
    /// Whether the server value is known for `date` (false right after a local rollover).
    public var hasServerValue: Bool

    // MARK: - Init

    public init(date: LocalDate, usedSeconds: Int = 0, usedSecondsAtSync: Int = 0, serverRemainingAtSync: Int? = nil, hasServerValue: Bool = false) {
        self.date = date
        self.usedSeconds = usedSeconds
        self.usedSecondsAtSync = usedSecondsAtSync
        self.serverRemainingAtSync = serverRemainingAtSync
        self.hasServerValue = hasServerValue
    }

    // MARK: - Mutations

    /// Returns the ledger rolled over to `date`, resetting the counter when the family day changed.
    public func rolled(to date: LocalDate) -> UsageLedger {
        guard date != self.date else { return self }
        return UsageLedger(date: date)
    }

    /// Adds foreground seconds observed locally.
    public func adding(seconds: Int) -> UsageLedger {
        var copy = self
        copy.usedSeconds += max(0, seconds)
        return copy
    }

    /// Raises the counter to at least `seconds` (a DeviceActivity threshold was reached).
    public func raised(toAtLeast seconds: Int) -> UsageLedger {
        var copy = self
        copy.usedSeconds = max(copy.usedSeconds, seconds)
        return copy
    }

    /// Records the server allowance received for this ledger's date.
    public func synced(with allowance: Allowance) -> UsageLedger {
        var copy = self
        if allowance.date != date {
            copy = UsageLedger(date: allowance.date)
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
