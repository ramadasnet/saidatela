import Foundation
import ManagedSettings
import SaidatelaCore

/// Dependency container available to every target: storage, keychain, selections, shields, API client.
final class SharedContainer {
    /// Process wide instance.
    static let shared = SharedContainer()

    let settings: AppSettings
    let store: SharedStore
    let keychain: KeychainStore
    let selections: SelectionStore
    let shields: ShieldApplier
    let notifier: LocalNotifier
    let api: APIClient

    // MARK: - Init

    init(settings: AppSettings = AppSettings()) {
        self.settings = settings
        let store = SharedStore(suiteName: AppGroup.identifier, queueDirectory: AppGroup.containerURL)
        let keychain = KeychainStore()
        let selections = SelectionStore(store: store)
        self.store = store
        self.keychain = keychain
        self.selections = selections
        self.shields = ShieldApplier(selections: selections)
        self.notifier = LocalNotifier()
        let defaultBase = settings.defaultAPIBaseURL
        // 429 deadlines live in the App Group store so the app and the monitor extension back off together.
        let rateLimiter = RateLimiter(
            persistence: RateLimitPersistence(load: store.rateLimitDeadline(for:), save: { store.setRateLimitDeadline($1, for: $0) }, clear: store.clearRateLimitDeadlines)
        )
        self.api = APIClient(
            userAgent: "Saidatela-iOS/\(AppSettings.appVersion)",
            rateLimiter: rateLimiter,
            baseURL: { store.apiBaseURL ?? defaultBase },
            token: { keychain.deviceToken }
        )
    }

    // MARK: - Convenience

    /// True when a device token exists.
    var isPaired: Bool {
        return keychain.deviceToken != nil
    }

    /// Effective server origin.
    var apiBaseURL: URL {
        return store.apiBaseURL ?? settings.defaultAPIBaseURL
    }

    /// Family clock for the cached state (device timezone when unpaired).
    var familyClock: FamilyClock {
        return FamilyClock(identifier: store.deviceState?.timezone ?? TimeZone.current.identifier)
    }

    /// Why an app (or a web domain when `token` is nil) is shielded right now. Explicitly blocked apps are
    /// "blocked by guardians", otherwise the category wide reason of the plan evaluated from the cached state.
    func blockReason(forApplication token: ApplicationToken?) -> BlockReason {
        if let token = token, selections.applicationTokens(for: [.blocked]).contains(token) {
            return .blockedByParents
        }
        guard let state = store.deviceState else { return .blockedByParents }
        let clock = FamilyClock(identifier: state.timezone)
        let ledger = store.usageLedger ?? UsageLedger(date: clock.localDate(Date()))
        let decision = PolicyEngine.evaluate(PolicyInput(state: state, usage: ledger, localProtection: store.localProtection, now: Date()))
        return decision.plan.reason ?? .blockedByParents
    }
}
