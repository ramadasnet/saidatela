import Foundation
import ManagedSettings
import SaidatelaCore

/// Maps a `ShieldPlan` onto the `ManagedSettingsStore`. This is the only place that touches ManagedSettings
/// so the app and the extensions enforce exactly the same thing.
final class ShieldApplier {
    /// Named store so the settings can be cleared as a whole on unlink.
    static let storeName = ManagedSettingsStore.Name("saidatela")

    private let store = ManagedSettingsStore(named: ShieldApplier.storeName)
    private let selections: SelectionStore
    private let log = CoreLog(category: "Shields")

    // MARK: - Init

    init(selections: SelectionStore) {
        self.selections = selections
    }

    // MARK: - Apply

    /// Applies the plan: category wide shields, explicit app shields, store block and tamper protection.
    func apply(_ plan: ShieldPlan) {
        // Explicit selections (block policy) are always shielded regardless of the category mode.
        let explicitApps = selections.applicationTokens(for: plan.applications)
        let explicitCategories = selections.categoryTokens(for: plan.applications)
        let explicitWeb = selections.webDomainTokens(for: plan.applications)
        let applications = explicitApps.isEmpty ? nil : explicitApps
        let webDomains = explicitWeb.isEmpty ? nil : explicitWeb
        let applicationCategories: ShieldSettings.ActivityCategoryPolicy<Application>?
        let webDomainCategories: ShieldSettings.ActivityCategoryPolicy<WebDomain>?

        switch plan.categories {
        case .none:
            applicationCategories = explicitCategories.isEmpty ? nil : .specific(explicitCategories)
            webDomainCategories = nil
        case .all(let exempt), .allExceptIntersection(let exempt):
            // Exempt tokens that are also explicitly blocked stay blocked (block policy has precedence).
            let exemptApps: Set<ApplicationToken>
            let exemptWeb: Set<WebDomainToken>
            if case .allExceptIntersection = plan.categories, let first = exempt.first {
                exemptApps = exempt.dropFirst().reduce(selections.applicationTokens(for: [first])) { $0.intersection(selections.applicationTokens(for: [$1])) }
                exemptWeb = exempt.dropFirst().reduce(selections.webDomainTokens(for: [first])) { $0.intersection(selections.webDomainTokens(for: [$1])) }
            } else {
                exemptApps = selections.applicationTokens(for: exempt)
                exemptWeb = selections.webDomainTokens(for: exempt)
            }
            applicationCategories = .all(except: exemptApps.subtracting(explicitApps))
            webDomainCategories = .all(except: exemptWeb.subtracting(explicitWeb))
        }

        // App Store block: rating 0 hides every app and IAP are denied.
        let maximumRating: Int? = plan.storeBlocked ? 0 : nil
        let denyInAppPurchases: Bool? = plan.storeBlocked ? true : nil
        let tamperProtection: Bool? = plan.tamperProtection ? true : nil
        if store.shield.applications != applications { store.shield.applications = applications }
        if store.shield.applicationCategories != applicationCategories { store.shield.applicationCategories = applicationCategories }
        if store.shield.webDomains != webDomains { store.shield.webDomains = webDomains }
        if store.shield.webDomainCategories != webDomainCategories { store.shield.webDomainCategories = webDomainCategories }
        if store.appStore.maximumRating != maximumRating { store.appStore.maximumRating = maximumRating }
        if store.appStore.denyInAppPurchases != denyInAppPurchases { store.appStore.denyInAppPurchases = denyInAppPurchases }
        if store.application.denyAppRemoval != tamperProtection { store.application.denyAppRemoval = tamperProtection }
        if store.dateAndTime.requireAutomaticDateAndTime != tamperProtection { store.dateAndTime.requireAutomaticDateAndTime = tamperProtection }
    }

    /// Removes every managed setting (protection disabled, unlink, authorization revoked).
    func clearAll() {
        store.clearAllSettings()
        log.info("Cleared all managed settings")
    }
}
