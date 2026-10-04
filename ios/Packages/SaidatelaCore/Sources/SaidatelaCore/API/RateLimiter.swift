import Foundation

/// Shared `429` backoff gate. When the server answers with `Retry-After` (docs/device-api.md "Conventions"),
/// every caller — sync, command acks, queue flushing, one-shot calls — waits out the deadline before hitting
/// the network again instead of hammering a rate limited server. One instance lives inside each `APIClient`.
public final class RateLimiter: @unchecked Sendable {
    private let lock = NSLock()
    private var blockedUntil: Date?
    /// Backoff used when the server sends a `429` without a `Retry-After` header.
    public let defaultRetryAfterSeconds: Int

    // MARK: - Init

    public init(defaultRetryAfterSeconds: Int = 60) {
        self.defaultRetryAfterSeconds = defaultRetryAfterSeconds
    }

    // MARK: - State

    /// Seconds left until requests are allowed again, nil when not rate limited.
    public func waitSeconds(now: Date = Date()) -> Int? {
        lock.lock()
        defer { lock.unlock() }
        guard let until = blockedUntil else { return nil }
        let remaining = Int((until.timeIntervalSince(now)).rounded(.up))
        if remaining <= 0 {
            blockedUntil = nil
            return nil
        }
        return remaining
    }

    /// Records a `429`: no request is sent before the `Retry-After` deadline (a sane default when absent).
    public func register(retryAfterSeconds: Int?, now: Date = Date()) {
        lock.lock()
        defer { lock.unlock() }
        let seconds = retryAfterSeconds.map { max(1, $0) } ?? defaultRetryAfterSeconds
        let until = now.addingTimeInterval(TimeInterval(seconds))
        // Never shorten an ongoing backoff (repeated 429s only extend it).
        blockedUntil = max(blockedUntil ?? until, until)
    }

    /// Clears the backoff (unlink / fresh start).
    public func reset() {
        lock.lock()
        defer { lock.unlock() }
        blockedUntil = nil
    }
}
