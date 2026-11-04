import ManagedSettings
import SaidatelaCore

/// Handles the shield buttons. Both record that the child just hit a blocked app (`blockEncountered`) so the
/// Saidatela app routes to the in-app blocked screen, where the secret 5-taps-in-2s gesture reveals the
/// offline PIN / online code unlock form. "Guardian unlock" additionally flags that the parent asked for it
/// (`parentUnlockRequested`), which reveals the form right away when the app opens. "OK" also posts a notification
/// telling why the app was closed, the same reason the shield shows.
final class ShieldActionExtension: ShieldActionDelegate {
    private let container = SharedContainer.shared
    private let log = CoreLog(category: "ShieldAction")

    // MARK: - Applications

    override func handle(action: ShieldAction, for application: ApplicationToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        completionHandler(respond(to: action, application: application))
    }

    override func handle(action: ShieldAction, for webDomain: WebDomainToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        completionHandler(respond(to: action, application: nil))
    }

    override func handle(action: ShieldAction, for category: ActivityCategoryToken, completionHandler: @escaping (ShieldActionResponse) -> Void) {
        completionHandler(respond(to: action, application: nil))
    }

    // MARK: - Helpers

    /// Maps the button to a response; every button closes the app, and both flag the in-app blocked screen.
    private func respond(to action: ShieldAction, application: ApplicationToken?) -> ShieldActionResponse {
        switch action {
        case .primaryButtonPressed:
            container.store.blockEncountered = true
            container.notifier.postBlocked(container.blockReason(forApplication: application))
            log.info("Shield dismissed after a block")
            return .close
        case .secondaryButtonPressed:
            container.store.parentUnlockRequested = true
            container.store.blockEncountered = true
            log.info("Guardian unlock requested from a shield")
            return .close
        default:
            return .close
        }
    }
}
