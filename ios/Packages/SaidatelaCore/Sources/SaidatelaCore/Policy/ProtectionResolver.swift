import Foundation

/// Protection pause decided on the device itself (PIN or online code), kept until it expires or is cleared.
public struct LocalProtectionOverride: Codable, Equatable, Sendable {
    /// `pin` or `code`.
    public var method: String
    public var disabledAt: Date
    /// nil means "until re-enabled manually".
    public var reactivateAt: Date?

    public init(method: String, disabledAt: Date = Date(), reactivateAt: Date? = nil) {
        self.method = method
        self.disabledAt = disabledAt
        self.reactivateAt = reactivateAt
    }

    /// True once the timer expired.
    public func isExpired(at now: Date) -> Bool {
        guard let reactivateAt = reactivateAt else { return false }
        return now >= reactivateAt
    }
}

/// Effective protection status combining the server view and the local override.
public struct ProtectionStatus: Equatable, Sendable {
    public var active: Bool
    /// Pending automatic re-activation instant when inactive.
    public var reactivateAt: Date?
    /// `pin` or `code` when inactive.
    public var method: String?
    /// True when a timer just expired and the device must report `{active: true, method: "auto"}`.
    public var expiredOverride: Bool

    public init(active: Bool, reactivateAt: Date? = nil, method: String? = nil, expiredOverride: Bool = false) {
        self.active = active
        self.reactivateAt = reactivateAt
        self.method = method
        self.expiredOverride = expiredOverride
    }

    /// Heartbeat representation.
    public var report: ProtectionReport {
        return ProtectionReport(active: active, reactivateAt: active ? nil : reactivateAt)
    }
}

/// Decides whether protection is currently active. Local decisions win over the server view because they are
/// always taken on the device (the server is informed asynchronously).
public enum ProtectionResolver {
    /// Resolves the effective status at `now`.
    public static func resolve(server: ProtectionState, local: LocalProtectionOverride?, now: Date) -> ProtectionStatus {
        if let local = local {
            if local.isExpired(at: now) {
                return ProtectionStatus(active: true, expiredOverride: true)
            }
            return ProtectionStatus(active: false, reactivateAt: local.reactivateAt, method: local.method)
        }
        if !server.active {
            if let reactivateAt = server.reactivateAt, now >= reactivateAt {
                return ProtectionStatus(active: true)
            }
            return ProtectionStatus(active: false, reactivateAt: server.reactivateAt, method: server.disabledBy)
        }
        return ProtectionStatus(active: true)
    }
}
