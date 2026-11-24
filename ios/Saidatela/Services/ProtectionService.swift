import Foundation
import SaidatelaCore

/// Pauses and re-enables protection following the Deactivation rules of the device API:
/// - guardian code: verified locally (works offline), mandatory 10 / 60 / 1440 minutes, reported with
///   `POST /api/device/protection {active: false, method: code, reactivateAfterMinutes}`,
/// - re-activation: local override cleared and `POST /api/device/protection {active: true, method: auto|manual}`.
@MainActor
final class ProtectionService {
    /// Errors surfaced to the unlock UI.
    enum ProtectionError: LocalizedError {
        case wrongCode
        case guardianCodeUnavailable
        case invalidReactivation

        var errorDescription: String? {
            switch self {
            case .wrongCode: return String(localized: "Wrong or expired guardian code.")
            case .guardianCodeUnavailable: return String(localized: "This device has not received its guardian code settings yet. Connect it to the internet once and try again.")
            case .invalidReactivation: return String(localized: "Choose when protection should resume.")
            }
        }
    }

    /// Allowed re-activation delays (minutes).
    static let presets = [10, 60, 1440]

    private let container: SharedContainer
    private let enforcer: Enforcer
    private let scheduler: ActivityScheduler
    private let sync: SyncService
    private let location: LocationService
    private let log = CoreLog(category: "Protection")

    // MARK: - Init

    init(container: SharedContainer, enforcer: Enforcer, scheduler: ActivityScheduler, sync: SyncService, location: LocationService) {
        self.container = container
        self.enforcer = enforcer
        self.scheduler = scheduler
        self.sync = sync
        self.location = location
    }

    // MARK: - Status

    /// Effective protection status right now.
    var status: ProtectionStatus? {
        return enforcer.enforce()?.protection
    }

    // MARK: - Guardian code

    /// Pauses protection with a guardian code verified offline against the cached `guardianCode` parameters.
    /// The matched counter is stored so the same code can never be used twice.
    func pause(withCode code: String, reactivateAfterMinutes: Int) async throws {
        guard Self.presets.contains(reactivateAfterMinutes) else { throw ProtectionError.invalidReactivation }
        let store = container.store
        guard let settings = store.deviceState?.guardianCode else { throw ProtectionError.guardianCodeUnavailable }
        let now = Date()
        guard let counter = GuardianCode.verify(code, settings: settings, at: now, lastAcceptedCounter: store.guardianCodeLastCounter) else {
            throw ProtectionError.wrongCode
        }
        store.guardianCodeLastCounter = counter
        let reactivateAt = now.addingTimeInterval(TimeInterval(reactivateAfterMinutes * 60))
        store.localProtection = LocalProtectionOverride(method: "code", disabledAt: now, reactivateAt: reactivateAt)
        location.reconcileEnforcementTracking()
        enforcer.enforce()
        scheduler.scheduleReactivation(at: reactivateAt)
        try store.enqueue(protectionReport: ProtectionRequest(active: false, method: "code", reactivateAfterMinutes: reactivateAfterMinutes))
        log.info("Protection paused with a guardian code for \(reactivateAfterMinutes) min")
        await sync.flushQueues()
        NotificationCenter.default.post(name: .saidatelaDidUpdate, object: nil)
    }

    // MARK: - Re-activation

    /// Re-enables protection now. `method` is `manual` (parent action) or `auto` (timer).
    func reactivate(method: String = "manual") async {
        container.store.localProtection = nil
        location.reconcileEnforcementTracking()
        scheduler.cancelReactivation()
        enforcer.enforce()
        do {
            try container.store.enqueue(protectionReport: ProtectionRequest(active: true, method: method))
        } catch {
            log.warning("Could not queue the reactivation report: \(error.localizedDescription)")
        }
        log.info("Protection re-enabled (\(method))")
        await sync.flushQueues()
        await sync.sync(reason: "reactivate")
        NotificationCenter.default.post(name: .saidatelaDidUpdate, object: nil)
    }
}
