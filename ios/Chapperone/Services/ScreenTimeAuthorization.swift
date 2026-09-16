import Foundation
import FamilyControls
import ChapperoneCore

/// Wraps `AuthorizationCenter` for the child device (`.individual` authorization).
final class ScreenTimeAuthorization {
    private let center = AuthorizationCenter.shared
    private let log = CoreLog(category: "ScreenTime")

    /// Current authorization status.
    var status: AuthorizationStatus {
        return center.authorizationStatus
    }

    /// True when Screen Time restrictions can be applied.
    var isApproved: Bool {
        return status == .approved
    }

    /// Requests authorization on the child device. Returns true when approved.
    @discardableResult
    func requestAuthorization() async -> Bool {
        do {
            try await center.requestAuthorization(for: .individual)
            log.info("Screen Time authorization approved")
            return true
        } catch {
            log.warning("Screen Time authorization failed: \(error.localizedDescription)")
            return false
        }
    }
}
