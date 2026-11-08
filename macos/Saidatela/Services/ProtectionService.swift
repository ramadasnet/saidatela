import Foundation
import SaidatelaCore

/// Guardian access and offline protection pauses. A guardian code (TOTP verified on the Mac) opens the guardian
/// area for a few minutes; pauses are only possible from there and always re-enable automatically.
@MainActor
final class ProtectionService {
    enum ProtectionError: LocalizedError {
        case wrongCode
        case lockedOut(seconds: Int)
        case guardianCodeUnavailable
        case invalidReactivation
        case sessionExpired

        var errorDescription: String? {
            switch self {
            case .wrongCode: return String(localized: "Wrong code. Ask a guardian for the current code.")
            case .lockedOut(let seconds): return String(localized: "Too many attempts. Try again in \(seconds) seconds.")
            case .guardianCodeUnavailable: return String(localized: "No guardian code is available yet. Connect to the internet once and try again.")
            case .invalidReactivation: return String(localized: "Choose when protection turns back on.")
            case .sessionExpired: return String(localized: "The guardian area was locked again. Enter a new code.")
            }
        }
    }

    /// Pause durations accepted by the server (minutes).
    static let presets = [10, 60, 1440]
    /// How long the guardian area stays open after a correct code.
    static let sessionDuration: TimeInterval = 300
    private static let maxAttempts = 5
    private static let lockout: TimeInterval = 60

    private unowned let model: AppModel
    private let log = CoreLog(category: "Protection")
    private var failedAttempts = 0
    private var lockedUntil: Date?
    private(set) var unlockedUntil: Date?
    private var reactivating = false

    init(model: AppModel) {
        self.model = model
    }

    var isGuardianUnlocked: Bool {
        return unlockedUntil.map { $0 > Date() } ?? false
    }

    /// Verifies a guardian code (replays rejected) and opens the guardian area.
    func unlock(withCode code: String) throws {
        let now = Date()
        if let until = lockedUntil, until > now { throw ProtectionError.lockedOut(seconds: Int(until.timeIntervalSince(now).rounded(.up))) }
        let store = model.store
        guard let settings = store.deviceState?.guardianCode else { throw ProtectionError.guardianCodeUnavailable }
        guard let counter = GuardianCode.verify(code, settings: settings, at: now, lastAcceptedCounter: store.guardianCodeLastCounter) else {
            failedAttempts += 1
            if failedAttempts >= Self.maxAttempts {
                failedAttempts = 0
                lockedUntil = now.addingTimeInterval(Self.lockout)
            }
            throw ProtectionError.wrongCode
        }
        failedAttempts = 0
        store.guardianCodeLastCounter = counter
        unlockedUntil = now.addingTimeInterval(Self.sessionDuration)
        log.info("Guardian area unlocked")
    }

    func lock() {
        unlockedUntil = nil
    }

    /// Pauses the protection from the unlocked guardian area until the chosen preset elapses.
    func pause(reactivateAfterMinutes minutes: Int) async throws {
        guard Self.presets.contains(minutes) else { throw ProtectionError.invalidReactivation }
        guard isGuardianUnlocked else { throw ProtectionError.sessionExpired }
        let now = Date()
        let reactivateAt = now.addingTimeInterval(TimeInterval(minutes * 60))
        model.store.localProtection = LocalProtectionOverride(method: "code", disabledAt: now, reactivateAt: reactivateAt)
        try model.store.enqueue(protectionReport: ProtectionRequest(active: false, method: "code", reactivateAfterMinutes: minutes))
        log.info("Protection paused with a guardian code for \(minutes) min")
        model.enforcer.enforce()
        await model.sync.flushQueues()
        model.refresh()
    }

    /// Turns the protection back on (`auto` when the pause expired, `manual` from the guardian area).
    func reactivate(method: String = "manual") async {
        guard !reactivating else { return }
        reactivating = true
        defer { reactivating = false }
        model.store.localProtection = nil
        do {
            try model.store.enqueue(protectionReport: ProtectionRequest(active: true, method: method))
        } catch {
            log.warning("Could not queue the reactivation report: \(error.localizedDescription)")
        }
        log.info("Protection re-enabled (\(method))")
        model.enforcer.enforce()
        await model.sync.flushQueues()
        await model.sync.sync(reason: "reactivate")
    }
}
