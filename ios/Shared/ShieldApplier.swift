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

        switch plan.categories {
        case .none:
            store.shield.applications = explicitApps.isEmpty ? nil : explicitApps
            store.shield.applicationCategories = explicitCategories.isEmpty ? nil : .specific(explicitCategories)
            store.shield.webDomains = explicitWeb.isEmpty ? nil : explicitWeb
            store.shield.webDomainCategories = nil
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
            store.shield.applications = explicitApps.isEmpty ? nil : explicitApps
            store.shield.applicationCategories = .all(except: exemptApps.subtracting(explicitApps))
            store.shield.webDomains = explicitWeb.isEmpty ? nil : explicitWeb
            store.shield.webDomainCategories = .all(except: exemptWeb.subtracting(explicitWeb))
        }

        // App Store block: rating 0 hides every app and IAP are denied.
        if plan.storeBlocked {
            store.appStore.maximumRating = 0
            store.appStore.denyInAppPurchases = true
        } else {
            store.appStore.maximumRating = nil
            store.appStore.denyInAppPurchases = nil
        }

        // Tamper protection while protection is active.
        if plan.tamperProtection {
            store.application.denyAppRemoval = true
            store.dateAndTime.requireAutomaticDateAndTime = true
        } else {
            store.application.denyAppRemoval = nil
            store.dateAndTime.requireAutomaticDateAndTime = nil
        }

        log.info("Applied plan categories=\(String(describing: plan.categories)) apps=\(explicitApps.count) store=\(plan.storeBlocked) tamper=\(plan.tamperProtection)")
    }

    /// Removes every managed setting (protection disabled, unlink, authorization revoked).
    func clearAll() {
        store.clearAllSettings()
        log.info("Cleared all managed settings")
    }
}
