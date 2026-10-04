import Foundation

/// Cross-process backing for `429` deadlines. On device the App Group store backs this so the app and the
/// monitor extension honor the same server limit; absent (tests) the backoff stays process-local.
public struct RateLimitPersistence {
    public var load: (String) -> Date?
    public var save: (String, Date?) -> Void
    public var clear: () -> Void

    public init(load: @escaping (String) -> Date?, save: @escaping (String, Date?) -> Void, clear: @escaping () -> Void) {
        self.load = load
        self.save = save
        self.clear = clear
    }
}

/// Shared `429` backoff gate. When the server answers with `Retry-After` (docs/device-api.md "Conventions"),
/// the request path that received the limit waits out the deadline before hitting the network again instead
/// of hammering a rate limited server. Backoffs are scoped per path on purpose: a throttled time request
/// (up to an hour on the server) must never delay protection reports, heartbeats or command acks. One
/// instance lives inside each `APIClient`.
public final class RateLimiter: @unchecked Sendable {
    private let lock = NSLock()
    private var blockedUntil: [String: Date] = [:]
    private let persistence: RateLimitPersistence?
    /// Backoff used when the server sends a `429` without a `Retry-After` header.
    public let defaultRetryAfterSeconds: Int

    // MARK: - Init

    public init(defaultRetryAfterSeconds: Int = 60, persistence: RateLimitPersistence? = nil) {
        self.defaultRetryAfterSeconds = defaultRetryAfterSeconds
        self.persistence = persistence
    }

    // MARK: - State

    /// Seconds left until requests to `scope` (a request path) are allowed again, nil when not rate limited.
    public func waitSeconds(for scope: String, now: Date = Date()) -> Int? {
        lock.lock()
        defer { lock.unlock() }
        if let persisted = persistence?.load(scope), persisted > (blockedUntil[scope] ?? .distantPast) {
            blockedUntil[scope] = persisted
        }
        guard let until = blockedUntil[scope] else { return nil }
        let remaining = Int((until.timeIntervalSince(now)).rounded(.up))
        if remaining <= 0 {
            blockedUntil.removeValue(forKey: scope)
            persistence?.save(scope, nil)
            return nil
        }
        return remaining
    }

    /// Records a `429` for `scope`: nothing is sent to it before the `Retry-After` deadline (a sane default
    /// when absent). Other paths are unaffected.
    public func register(retryAfterSeconds: Int?, for scope: String, now: Date = Date()) {
        lock.lock()
        defer { lock.unlock() }
        let seconds = retryAfterSeconds.map { max(1, $0) } ?? defaultRetryAfterSeconds
        let until = now.addingTimeInterval(TimeInterval(seconds))
        // Never shorten an ongoing backoff (repeated 429s only extend it).
        let deadline = max(blockedUntil[scope] ?? until, until)
        blockedUntil[scope] = deadline
        persistence?.save(scope, deadline)
    }

    /// Clears the backoff (nil scope clears every path; unlink / fresh start).
    public func reset(scope: String? = nil) {
        lock.lock()
        defer { lock.unlock() }
        if let scope = scope {
            blockedUntil.removeValue(forKey: scope)
            persistence?.save(scope, nil)
        } else {
            blockedUntil.removeAll()
            persistence?.clear()
        }
    }
}
