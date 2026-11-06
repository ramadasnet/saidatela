import Foundation
import CoreLocation
import SaidatelaCore

/// One-shot high accuracy location fixes for the `locate` command, plus permission handling for onboarding.
final class LocationService: NSObject, CLLocationManagerDelegate {
    /// Errors reported back in the command acknowledgement.
    enum LocationError: LocalizedError {
        case denied
        case timeout
        case unavailable(String)

        var errorDescription: String? {
            switch self {
            case .denied: return "Location permission denied"
            case .timeout: return "Location fix timed out"
            case .unavailable(let reason): return "Location unavailable: \(reason)"
            }
        }
    }

    private let manager = CLLocationManager()
    private let settings: AppSettings
    private let log = CoreLog(category: "Location")
    private var continuation: CheckedContinuation<CLLocation, Error>?
    /// Callers waiting for the answer to the "when in use" prompt (repeated taps share one prompt).
    private var authorizationContinuations: [CheckedContinuation<CLAuthorizationStatus, Never>] = []
    private var timeoutTask: Task<Void, Never>?

    // MARK: - Init

    init(settings: AppSettings) {
        self.settings = settings
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
    }

    // MARK: - Permissions

    /// Current authorization status.
    var authorizationStatus: CLAuthorizationStatus {
        return manager.authorizationStatus
    }

    /// True when at least "when in use" was granted.
    var isAuthorized: Bool {
        return authorizationStatus == .authorizedAlways || authorizationStatus == .authorizedWhenInUse
    }

    /// Requests "when in use" and then "always" (the second prompt is shown by iOS later, at its discretion).
    /// Runs on the main actor, like the delegate callbacks of the manager created there.
    @MainActor
    func requestPermissions() async -> CLAuthorizationStatus {
        if authorizationStatus == .notDetermined {
            let status = await withCheckedContinuation { (continuation: CheckedContinuation<CLAuthorizationStatus, Never>) in
                authorizationContinuations.append(continuation)
                if authorizationContinuations.count == 1 {
                    manager.requestWhenInUseAuthorization()
                }
            }
            if status == .authorizedWhenInUse {
                manager.requestAlwaysAuthorization()
            }
            return status
        }
        if authorizationStatus == .authorizedWhenInUse {
            manager.requestAlwaysAuthorization()
        }
        return authorizationStatus
    }

    // MARK: - Fix

    /// Requests a single location with a timeout from the settings.
    @MainActor
    func requestOneShot() async throws -> CLLocation {
        guard isAuthorized else { throw LocationError.denied }
        if continuation != nil { throw LocationError.unavailable("Another request is in progress") }
        return try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            self.timeoutTask = Task { [weak self] in
                try? await Task.sleep(nanoseconds: UInt64((self?.settings.locationTimeout ?? 20) * 1_000_000_000))
                self?.finish(.failure(LocationError.timeout))
            }
            manager.requestLocation()
        }
    }

    /// Builds the API payload from a fix.
    static func request(from location: CLLocation) -> LocationRequest {
        return LocationRequest(latitude: location.coordinate.latitude, longitude: location.coordinate.longitude, accuracyMeters: max(0, location.horizontalAccuracy), at: location.timestamp)
    }

    /// Completes the pending request exactly once.
    @MainActor
    private func finish(_ result: Result<CLLocation, Error>) {
        timeoutTask?.cancel()
        timeoutTask = nil
        guard let continuation = continuation else { return }
        self.continuation = nil
        continuation.resume(with: result)
    }

    // MARK: - CLLocationManagerDelegate

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        Task { @MainActor in finish(.success(location)) }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let mapped: LocationError = (error as? CLError)?.code == .denied ? .denied : .unavailable(error.localizedDescription)
        Task { @MainActor in finish(.failure(mapped)) }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        log.info("Location authorization changed: \(manager.authorizationStatus.rawValue)")
        let status = manager.authorizationStatus
        guard status != .notDetermined else { return }
        Task { @MainActor in
            let waiting = authorizationContinuations
            authorizationContinuations = []
            waiting.forEach { $0.resume(returning: status) }
        }
    }
}
