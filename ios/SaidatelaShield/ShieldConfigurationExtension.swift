import ManagedSettings
import ManagedSettingsUI
import UIKit
import SaidatelaCore

/// Appearance of the system shield. The reason comes from the cached state evaluated right now; the secondary
/// button hands over to the ShieldAction extension ("Guardian unlock").
final class ShieldConfigurationExtension: ShieldConfigurationDataSource {
    private let container = SharedContainer.shared

    // MARK: - Applications

    override func configuration(shielding application: Application) -> ShieldConfiguration {
        return makeConfiguration(reason: reason(forApplication: application.token))
    }

    override func configuration(shielding application: Application, in category: ActivityCategory) -> ShieldConfiguration {
        return makeConfiguration(reason: reason(forApplication: application.token))
    }

    // MARK: - Web domains

    override func configuration(shielding webDomain: WebDomain) -> ShieldConfiguration {
        return makeConfiguration(reason: reason(forApplication: nil))
    }

    override func configuration(shielding webDomain: WebDomain, in category: ActivityCategory) -> ShieldConfiguration {
        return makeConfiguration(reason: reason(forApplication: nil))
    }

    // MARK: - Helpers

    /// Explicitly blocked apps show "blocked by parents", otherwise the category wide reason of the plan.
    private func reason(forApplication token: ApplicationToken?) -> BlockReason {
        if let token = token, container.selections.applicationTokens(for: [.blocked]).contains(token) {
            return .blockedByParents
        }
        guard let state = container.store.deviceState else { return .blockedByParents }
        let clock = FamilyClock(identifier: state.timezone)
        let ledger = container.store.usageLedger ?? UsageLedger(date: clock.localDate(Date()))
        let decision = PolicyEngine.evaluate(PolicyInput(state: state, usage: ledger, localProtection: container.store.localProtection, now: Date()))
        return decision.plan.reason ?? .blockedByParents
    }

    /// Shield with the Saidatela look, "OK" and "Guardian unlock" buttons.
    private func makeConfiguration(reason: BlockReason) -> ShieldConfiguration {
        return ShieldConfiguration(
            backgroundBlurStyle: .systemUltraThinMaterialDark,
            backgroundColor: UIColor(red: 0.10, green: 0.12, blue: 0.20, alpha: 1),
            icon: UIImage(systemName: "hand.raised.fill"),
            title: ShieldConfiguration.Label(text: String(localized: "Blocked"), color: .white),
            subtitle: ShieldConfiguration.Label(text: "\(reason.title). \(reason.message)", color: UIColor(white: 0.85, alpha: 1)),
            primaryButtonLabel: ShieldConfiguration.Label(text: String(localized: "OK"), color: .black),
            primaryButtonBackgroundColor: .white,
            secondaryButtonLabel: ShieldConfiguration.Label(text: String(localized: "Guardian unlock"), color: UIColor(white: 0.85, alpha: 1))
        )
    }
}
