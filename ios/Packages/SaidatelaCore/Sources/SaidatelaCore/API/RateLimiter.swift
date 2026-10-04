import Foundation

/// Shared `429` backoff gate. When the server answers with `Retry-After` (docs/device-api.md "Conventions"),
/// the request path that received the limit waits out the deadline before hitting the network again instead
/// of hammering a rate limited server. Backoffs are scoped per path on purpose: a throttled time request
/// (up to an hour on the server) must never delay protection reports, heartbeats or command acks. One
/// instance lives inside each `APIClient`.
public final class RateLimiter: @unchecked Sendable {
    private let lock = NSLock()
    private var blockedUntil: [String: Date] = [:]
    /// Backoff used when the server sends a `429` without a `Retry-After` header.
    public let defaultRetryAfterSeconds: Int

    // MARK: - Init

    public init(defaultRetryAfterSeconds: Int = 60) {
        self.defaultRetryAfterSeconds = defaultRetryAfterSeconds
    }

    // MARK: - State

    /// Seconds left until requests to `scope` (a request path) are allowed again, nil when not rate limited.
    public func waitSeconds(for scope: String, now: Date = Date()) -> Int? {
        lock.lock()
        defer { lock.unlock() }
        guard let until = blockedUntil[scope] else { return nil }
        let remaining = Int((until.timeIntervalSince(now)).rounded(.up))
        if remaining <= 0 {
            blockedUntil.removeValue(forKey: scope)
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
        blockedUntil[scope] = max(blockedUntil[scope] ?? until, until)
    }

    /// Clears the backoff (nil scope clears every path; unlink / fresh start).
    public func reset(scope: String? = nil) {
        lock.lock()
        defer { lock.unlock() }
        if let scope = scope {
            blockedUntil.removeValue(forKey: scope)
        } else {
            blockedUntil.removeAll()
        }
    }
}
