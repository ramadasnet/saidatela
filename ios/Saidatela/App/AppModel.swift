import Foundation
import SwiftUI
import Combine
import SaidatelaCore

/// Central observable model: decides which screen is shown and exposes the cached state and the current
/// policy decision to the views. All mutations of the shared storage happen in the services; the model only
/// re-reads them when notified.
@MainActor
final class AppModel: ObservableObject {
    /// Process wide instance (also used by the delegate before the SwiftUI scene exists).
    static let shared = AppModel()

    /// Top level screens.
    enum Route: Equatable {
        case pairing
        case onboarding
        case home
        case blocked
        case protectionIncomplete
    }

    let services: AppServices

    @Published private(set) var route: Route = .pairing
    @Published private(set) var state: DeviceState?
    @Published private(set) var decision: PolicyDecision?
    @Published private(set) var isSyncing = false
    @Published private(set) var lastSyncError: String?
    /// Pairing payload received through the URL scheme, consumed by the pairing screen.
    @Published var pendingPairing: PairingPayload?

    private var cancellables: Set<AnyCancellable> = []
    private var reactivationTimer: Timer?
    private let log = CoreLog(category: "AppModel")

    // MARK: - Init

    init(services: AppServices? = nil) {
        self.services = services ?? AppServices()
        NotificationCenter.default.publisher(for: .saidatelaDidUpdate)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in self?.refresh() }
            .store(in: &cancellables)
        NotificationCenter.default.publisher(for: .saidatelaDidUnlink)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in self?.refresh() }
            .store(in: &cancellables)
    }

    // MARK: - Lifecycle

    /// Called once at launch: evaluates the cached state, starts monitors and syncs when paired.
    func start() {
        refresh()
        guard services.container.isPaired else { return }
        services.network.start()
        Task { await services.sync.sync(reason: "launch") }
        services.backgroundRefresh.schedule()
    }

    /// Scene phase handling: foreground sync + usage tracking, background refresh scheduling.
    func scenePhaseChanged(_ phase: ScenePhase) {
        switch phase {
        case .active:
            refresh()
            guard services.container.isPaired else { return }
            services.usage.becameActive()
            services.network.start()
            Task { await services.sync.sync(reason: "foreground") }
            startReactivationTimer()
        case .background, .inactive:
            services.usage.becameInactive()
            reactivationTimer?.invalidate()
            if services.container.isPaired {
                services.backgroundRefresh.schedule()
            }
        @unknown default:
            break
        }
    }

    /// Pairing deep link (`saidatela://pair?code=...&api=...`).
    func handle(url: URL) {
        guard url.scheme?.lowercased() == services.container.settings.pairingScheme.lowercased(), let payload = PairingPayload.parse(url.absoluteString) else {
            log.warning("Ignored URL \(url.absoluteString)")
            return
        }
        pendingPairing = payload
    }

    // MARK: - Refresh

    /// Re-reads the shared storage, re-evaluates the policy and recomputes the route. The full day plan
    /// (thresholds, window alerts) is refreshed too, so an open app self-heals across midnight even offline.
    func refresh() {
        let container = services.container
        state = container.store.deviceState
        decision = services.enforcer.refreshPlan()
        isSyncing = services.sync.isSyncing
        lastSyncError = services.sync.lastError

        guard container.isPaired else {
            route = .pairing
            return
        }
        if !container.store.onboardingCompleted {
            route = .onboarding
            return
        }
        if container.store.authorizationRevoked {
            route = .protectionIncomplete
            return
        }
        // The blocked screen (with the secret parent gesture) must be reachable for every block kind:
        // device wide blocks land here directly, single app blocks after the child hit the shield over a
        // blocked app (recorded by the ShieldAction extension).
        if container.store.parentUnlockRequested || container.store.blockEncountered || (decision?.plan.blocksEverything ?? false) {
            route = .blocked
            return
        }
        route = .home
    }

    /// Marks the post pairing steps as done.
    func completeOnboarding() {
        services.container.store.onboardingCompleted = true
        services.network.start()
        Task { await services.sync.sync(reason: "onboarding") }
        services.backgroundRefresh.schedule()
        refresh()
    }

    /// The child closed the in-app blocked screen (after a shield interaction or an unlock).
    func dismissBlocked() {
        services.container.store.parentUnlockRequested = false
        services.container.store.blockEncountered = false
        refresh()
    }

    /// Manual sync from the parent area.
    func forceSync() {
        Task {
            await services.sync.sync(reason: "manual", fetchStateFirst: true)
            refresh()
        }
    }

    /// Retries the Screen Time authorization after it was revoked.
    func retryAuthorization() {
        Task {
            _ = await services.screenTime.requestAuthorization()
            await services.sync.sync(reason: "authorization-retry")
            refresh()
        }
    }

    // MARK: - Helpers

    /// True when an offline PIN exists.
    var pinConfigured: Bool {
        return services.pin.isConfigured
    }

    /// Family clock for the cached state.
    var clock: FamilyClock {
        return services.container.familyClock
    }

    /// Re-evaluates every 30 s while in the foreground so pauses expire and windows close on time.
    private func startReactivationTimer() {
        reactivationTimer?.invalidate()
        reactivationTimer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.refresh()
                await self?.services.sync.flushQueues()
            }
        }
    }
}
