import Foundation
import SaidatelaCore

/// Minimal heartbeat usable outside the app process. The DeviceActivityMonitor extension reports usage as
/// soon as a budget threshold is crossed — the app itself may not wake up for hours — so the cross-device
/// budget the server computes stays fresh and extra time reaches this device quickly. Command handling,
/// queue flushing and DNS stay in the app's `SyncService`; this only pushes `usedSecondsToday` and adopts
/// the returned state exactly like the app does on every sync.
final class SyncBridge {
    private let container: SharedContainer
    private let log = CoreLog(category: "SyncBridge")
    /// Called after a freshly received state is adopted (the owner refreshes enforcement so a granted
    /// allowance or changed config applies immediately instead of waiting for the next trigger).
    var onAdopted: (() -> Void)?

    // MARK: - Init

    init(container: SharedContainer = .shared) {
        self.container = container
    }

    // MARK: - Heartbeat

    /// Sends the current usage and adopts the returned state. Throttled and rate limit aware (the 429
    /// backoff is shared across processes through the App Group store).
    func heartbeat(reason: String) async {
        guard container.isPaired, let state = container.store.deviceState else { return }
        let now = Date()
        if let last = container.store.lastHeartbeatAt, now.timeIntervalSince(last) < 15 {
            log.info("Heartbeat (\(reason)) skipped, one was just sent")
            return
        }
        let clock = FamilyClock(identifier: state.timezone)
        let ledger = (container.store.usageLedger ?? UsageLedger(date: clock.localDate(now))).rolled(to: clock.localDate(now))
        let protection = ProtectionResolver.resolve(server: state.protection, local: container.store.localProtection, now: now).report
        // Only the mandatory fields: every other heartbeat field is optional per docs/device-api.md.
        let request = HeartbeatRequest(date: ledger.date, usedSecondsToday: ledger.usedSeconds, protection: protection)
        do {
            let updated = try await container.api.heartbeat(request)
            container.store.lastHeartbeatAt = Date()
            adopt(updated, now: now)
            log.info("Heartbeat (\(reason)) sent")
        } catch let error as APIError {
            switch error {
            case .unauthorized:
                // The app unlinks (and clears everything) on its next sync.
                log.warning("Device unlinked (401), leaving unlink to the app")
            case .rateLimited(let retryAfter):
                log.warning("Rate limited, backing off \(retryAfter.map { String($0) } ?? "default")s")
            default:
                log.warning("Heartbeat (\(reason)) failed: \(error.errorDescription ?? "unknown error")")
            }
        } catch {
            log.warning("Heartbeat (\(reason)) failed: \(error.localizedDescription)")
        }
    }

    // MARK: - Helpers

    /// Persists a freshly received state the same way the app does on every sync.
    private func adopt(_ state: DeviceState, now: Date) {
        let store = container.store
        store.deviceState = state
        let clock = FamilyClock(identifier: state.timezone)
        let ledger = (store.usageLedger ?? UsageLedger(date: clock.localDate(now))).rolled(to: clock.localDate(now))
        store.usageLedger = ledger.synced(with: state.allowance)
        onAdopted?()
    }
}
