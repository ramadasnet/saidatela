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
        return makeConfiguration(reason: container.blockReason(forApplication: application.token))
    }

    override func configuration(shielding application: Application, in category: ActivityCategory) -> ShieldConfiguration {
        return makeConfiguration(reason: container.blockReason(forApplication: application.token))
    }

    // MARK: - Web domains

    override func configuration(shielding webDomain: WebDomain) -> ShieldConfiguration {
        return makeConfiguration(reason: container.blockReason(forApplication: nil))
    }

    override func configuration(shielding webDomain: WebDomain, in category: ActivityCategory) -> ShieldConfiguration {
        return makeConfiguration(reason: container.blockReason(forApplication: nil))
    }

    // MARK: - Helpers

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
