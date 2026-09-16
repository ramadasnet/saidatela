import ManagedSettings
import ChapperoneCore

/// Handles the shield buttons. "OK" closes the shielded app; "Parent unlock" raises a flag in the App Group so
/// the Chapperone app shows the in-app blocked screen (with the hidden PIN / code form) when opened next.
final class ShieldActionExtension: ShieldActionDelegate {
    private let container = SharedContainer.shared
    private let log = CoreLog(category: "ShieldAction")

    // MARK: - Applications

    override func handle(action: ShieldAction, for application: ApplicationToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        completionHandler(respond(to: action))
    }

    override func handle(action: ShieldAction, for webDomain: WebDomainToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        completionHandler(respond(to: action))
    }

    override func handle(action: ShieldAction, for category: ActivityCategoryToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        completionHandler(respond(to: action))
    }

    // MARK: - Helpers

    /// Maps the button to a response; both buttons close the app, the secondary one also sets the flag.
    private func respond(to action: ShieldAction) -> ShieldActionResponse {
        switch action {
        case .primaryButtonPressed:
            return .close
        case .secondaryButtonPressed:
            container.store.parentUnlockRequested = true
            log.info("Parent unlock requested from a shield")
            return .close
        default:
            return .close
        }
    }
}
