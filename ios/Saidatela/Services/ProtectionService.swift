import Foundation
import SaidatelaCore

/// Pauses and re-enables protection following the Deactivation rules of the device API:
/// - offline PIN: verified locally, mandatory 10 or 60 minutes, reported with `POST /api/device/protection`,
/// - online code: `POST /api/device/deactivate` with optional 10 / 60 / 1440 minutes,
/// - re-activation: local override cleared and `POST /api/device/protection {active: true, method: auto|manual}`.
@MainActor
final class ProtectionService {
    /// Errors surfaced to the unlock UI.
    enum ProtectionError: LocalizedError {
        case wrongPin
        case invalidReactivation
        case api(APIError)

        var errorDescription: String? {
            switch self {
            case .wrongPin: return String(localized: "Wrong PIN.")
            case .invalidReactivation: return String(localized: "Choose when protection should resume.")
            case .api(let error): return error.errorDescription
            }
        }
    }

    /// Allowed presets (minutes).
    static let pinPresets = [10, 60]
    static let codePresets = [10, 60, 1440]

    private let container: SharedContainer
    private let enforcer: Enforcer
    private let scheduler: ActivityScheduler
    private let sync: SyncService
    private let log = CoreLog(category: "Protection")

    // MARK: - Init

    init(container: SharedContainer, enforcer: Enforcer, scheduler: ActivityScheduler, sync: SyncService) {
        self.container = container
        self.enforcer = enforcer
        self.scheduler = scheduler
        self.sync = sync
    }

    // MARK: - Status

    /// Effective protection status right now.
    var status: ProtectionStatus? {
        return enforcer.enforce()?.protection
    }

    // MARK: - PIN path

    /// Pauses protection with the offline PIN. The re-activation delay is mandatory (10 or 60 minutes).
    /// `verify` is async because hashing the PIN happens off the main actor.
    func pause(withPin pin: String, verify: (String) async -> Bool, reactivateAfterMinutes: Int) async throws {
        guard Self.pinPresets.contains(reactivateAfterMinutes) else { throw ProtectionError.invalidReactivation }
        guard await verify(pin) else { throw ProtectionError.wrongPin }
        let now = Date()
        let reactivateAt = now.addingTimeInterval(TimeInterval(reactivateAfterMinutes * 60))
        container.store.localProtection = LocalProtectionOverride(method: "pin", disabledAt: now, reactivateAt: reactivateAt)
        enforcer.enforce()
        scheduler.scheduleReactivation(at: reactivateAt)
        try container.store.enqueue(protectionReport: ProtectionRequest(active: false, method: "pin", reactivateAfterMinutes: reactivateAfterMinutes))
        log.info("Protection paused with PIN for \(reactivateAfterMinutes) min")
        await sync.flushQueues()
        NotificationCenter.default.post(name: .saidatelaDidUpdate, object: nil)
    }

    // MARK: - Code path

    /// Pauses protection with a one time online code. Requires connectivity; the server validates the code.
    func deactivate(withCode code: String, reactivateAfterMinutes: Int?) async throws {
        if let minutes = reactivateAfterMinutes, !Self.codePresets.contains(minutes) { throw ProtectionError.invalidReactivation }
        let normalized = PairingPayload.normalize(code: code)
        do {
            let response = try await container.api.deactivate(DeactivateRequest(code: normalized, reactivateAfterMinutes: reactivateAfterMinutes))
            let reactivateAt = response.protection.reactivateAt ?? reactivateAfterMinutes.map { Date().addingTimeInterval(TimeInterval($0 * 60)) }
            container.store.localProtection = LocalProtectionOverride(method: "code", disabledAt: response.protection.disabledAt ?? Date(), reactivateAt: reactivateAt)
            enforcer.enforce()
            if let reactivateAt = reactivateAt {
                scheduler.scheduleReactivation(at: reactivateAt)
            } else {
                scheduler.cancelReactivation()
            }
            log.info("Protection deactivated with code, reactivateAt=\(reactivateAt.map(JSONCoding.string(from:)) ?? "none")")
            NotificationCenter.default.post(name: .saidatelaDidUpdate, object: nil)
        } catch let error as APIError {
            if case .unauthorized = error { sync.unlink() }
            throw ProtectionError.api(error)
        }
    }

    // MARK: - Re-activation

    /// Re-enables protection now. `method` is `manual` (parent action) or `auto` (timer).
    func reactivate(method: String = "manual") async {
        container.store.localProtection = nil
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
