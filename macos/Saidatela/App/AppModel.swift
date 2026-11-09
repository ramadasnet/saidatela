import AppKit
import SaidatelaCore
import SwiftUI

/// What the full screen overlay shows: the whole Mac blocked, or why the frontmost app was just closed.
enum OverlayMode: Equatable {
    case device(MacBlockReason)
    case app(MacBlockReason, appName: String)

    var reason: MacBlockReason {
        switch self {
        case .device(let reason), .app(let reason, _): return reason
        }
    }
}

/// App state and dependency container shared by every view and service.
@MainActor
final class AppModel: ObservableObject {
    enum Route {
        case pairing
        case setup
        case home
    }

    @Published private(set) var route: Route = .pairing
    @Published private(set) var state: DeviceState?
    @Published private(set) var isPaired = false
    @Published var decision: PolicyDecision?
    @Published var overlayMode: OverlayMode?
    @Published var lastError: String?
    @Published var isSyncing = false
    @Published var missingPermissions: [String] = []

    let settings: AppSettings
    let store: SharedStore
    let keychain: KeychainStore
    let api: APIClient
    let notifier = LocalNotifier()
    let location: LocationService
    let network: NetworkMonitor
    let nextDns: NextDnsService
    let backgroundGuard = BackgroundGuard()
    let isAdministrator = DeviceInfoProvider.isAdministrator

    lazy var enforcer = Enforcer(model: self)
    lazy var sync = SyncService(model: self)
    lazy var protection = ProtectionService(model: self)
    lazy var overlay = OverlayController(model: self)

    var canQuit: Bool {
        return MacLifecycle.canQuit(isPaired: isPaired, server: store.deviceState?.protection, local: store.localProtection)
    }

    init() {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Saidatela", isDirectory: true)
        try? FileManager.default.createDirectory(at: support, withIntermediateDirectories: true)
        let settings = AppSettings()
        let store = SharedStore(suiteName: nil, queueDirectory: support)
        let keychain = KeychainStore()
        let fallback = settings.defaultAPIBaseURL
        self.settings = settings
        self.store = store
        self.keychain = keychain
        api = APIClient(userAgent: "Saidatela-macOS", baseURL: { store.apiBaseURL ?? fallback }, token: { keychain.deviceToken })
        location = LocationService(timeout: settings.locationTimeout, autoTrackingAllowed: { [weak store, weak keychain] in
            guard keychain?.deviceToken != nil else { return false }
            return !(store?.deviceState?.config.privacyMode ?? false)
        })
        network = NetworkMonitor(store: store)
        nextDns = NextDnsService(store: store)
    }

    /// Launch: restores the cached state and resumes enforcement when paired.
    func start() {
        refresh()
        location.reconcileAutomaticTracking()
        if isPaired { startServices() }
    }

    func startServices() {
        location.onAutomaticLocation = { [weak self] fix in
            Task { @MainActor in
                await self?.sync.sendAutomaticLocation(fix)
            }
        }
        location.reconcileAutomaticTracking()
        backgroundGuard.register()
        network.start()
        enforcer.start()
        sync.start()
    }

    func stopServices() {
        enforcer.stop()
        location.stopAutomaticTracking()
    }

    /// Republishes the persisted state for the views.
    func refresh() {
        state = store.deviceState
        isPaired = keychain.deviceToken != nil && state != nil
        if !isPaired {
            route = .pairing
        } else {
            route = store.onboardingCompleted ? .home : .setup
        }
    }

    func completeSetup() {
        store.onboardingCompleted = true
        refresh()
    }

    /// Pairing links (`saidatela://pair?code=...&api=...`) opened from the dashboard.
    func handle(url: URL) {
        guard url.scheme == settings.pairingScheme, !isPaired, let payload = PairingPayload.parse(url.absoluteString) else { return }
        Task {
            do {
                try await sync.pair(payload)
            } catch {
                lastError = (error as? APIError)?.errorDescription ?? error.localizedDescription
            }
        }
    }

    /// Re-reads the permissions for the setup checklist and the guardian area.
    func refreshPermissions() async {
        missingPermissions = await sync.missingPermissions()
    }
}
