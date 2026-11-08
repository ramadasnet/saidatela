import Foundation
import SaidatelaCore

/// State of the pairing screen: manual code entry, QR payloads and the pairing call.
@MainActor
final class PairingViewModel: ObservableObject {
    @Published var code: String = "" {
        didSet {
            // Auto uppercase and strip separators while typing, capped to the code length.
            let normalized = String(PairingPayload.normalize(code: code).prefix(PairingPayload.codeLength))
            if normalized != code { code = normalized }
        }
    }
    @Published private(set) var apiBaseURL: URL?
    @Published private(set) var isPairing = false
    @Published var errorMessage: String?
    @Published var showScanner = false

    private let sync: SyncService
    private let defaultBaseURL: URL

    // MARK: - Init

    init(sync: SyncService, defaultBaseURL: URL) {
        self.sync = sync
        self.defaultBaseURL = defaultBaseURL
    }

    // MARK: - Derived

    /// True when the code has the right shape.
    var canPair: Bool {
        return PairingPayload.isValid(code: code) && !isPairing
    }

    /// Server the app will talk to (shown on the pairing screen in Debug builds only).
    var serverLabel: String {
        return (apiBaseURL ?? defaultBaseURL).host ?? defaultBaseURL.absoluteString
    }

    // MARK: - Actions

    /// Applies a payload coming from the QR scanner or the URL scheme.
    func apply(payload: PairingPayload) {
        code = payload.code
        apiBaseURL = payload.apiBaseURL
        errorMessage = nil
        showScanner = false
    }

    /// Handles a raw scanned string.
    func handleScanned(_ raw: String) {
        guard let payload = PairingPayload.parse(raw) else {
            errorMessage = String(localized: "This QR code is not a Saidatela pairing code.")
            showScanner = false
            return
        }
        apply(payload: payload)
    }

    /// Calls `POST /api/device/pair`. Returns true on success.
    func pair() async -> Bool {
        guard canPair else { return false }
        isPairing = true
        errorMessage = nil
        defer { isPairing = false }
        do {
            _ = try await sync.pair(PairingPayload(code: code, apiBaseURL: apiBaseURL))
            return true
        } catch let error as APIError {
            switch error {
            case .conflict: errorMessage = String(localized: "This code was already used. Generate a new one in the dashboard.")
            case .forbidden: errorMessage = String(localized: "Invalid or expired code.")
            default: errorMessage = error.localizedDescription
            }
            return false
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }
}
