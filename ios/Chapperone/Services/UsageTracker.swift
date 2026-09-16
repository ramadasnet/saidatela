import Foundation
import ChapperoneCore

/// Counts the time the Chapperone app itself spends in the foreground (the only usage iOS lets us observe
/// directly) and drives the periodic foreground heartbeat. DeviceActivity thresholds cover the other apps.
final class UsageTracker {
    private let enforcer: Enforcer
    private let sync: SyncService
    private let interval: TimeInterval
    private var timer: Timer?
    private var activeSince: Date?
    private let log = CoreLog(category: "Usage")

    // MARK: - Init

    init(enforcer: Enforcer, sync: SyncService, interval: TimeInterval) {
        self.enforcer = enforcer
        self.sync = sync
        self.interval = max(15, interval)
    }

    // MARK: - Scene phases

    /// App became active: start counting and ticking.
    func becameActive() {
        activeSince = Date()
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
            self?.tick()
        }
    }

    /// App left the foreground: flush the partial minute.
    func becameInactive() {
        timer?.invalidate()
        timer = nil
        flush()
    }

    // MARK: - Ticks

    /// Every interval: record elapsed foreground time, re-enforce and heartbeat.
    private func tick() {
        flush()
        activeSince = Date()
        Task { await sync.sync(reason: "timer") }
    }

    /// Adds the elapsed seconds since the last flush to the ledger.
    private func flush() {
        guard let since = activeSince else { return }
        let elapsed = Int(Date().timeIntervalSince(since))
        activeSince = nil
        guard elapsed > 0 else { return }
        enforcer.recordForeground(seconds: elapsed)
        NotificationCenter.default.post(name: .chapperoneDidUpdate, object: nil)
    }
}
