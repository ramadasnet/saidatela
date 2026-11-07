import CoreLocation
import Foundation
import SaidatelaCore

/// Core Location wrapper: permission and one-shot fixes for the `locate` command.
@MainActor
final class LocationService: NSObject, CLLocationManagerDelegate {
    enum LocationError: LocalizedError {
        case notAuthorized
        case timeout

        var errorDescription: String? {
            switch self {
            case .notAuthorized: return "Location permission missing"
            case .timeout: return "No location fix in time"
            }
        }
    }

    private let manager = CLLocationManager()
    private let timeout: TimeInterval
    private var continuation: CheckedContinuation<CLLocation, Error>?
    private var timeoutTask: Task<Void, Never>?

    init(timeout: TimeInterval) {
        self.timeout = timeout
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    var isAuthorized: Bool {
        let status = manager.authorizationStatus
        return CLLocationManager.locationServicesEnabled() && (status == .authorizedAlways || status == .authorized)
    }

    var isUndetermined: Bool {
        return manager.authorizationStatus == .notDetermined
    }

    func requestAuthorization() {
        manager.requestAlwaysAuthorization()
    }

    /// One location fix, failing after the configured timeout.
    func requestOneShot() async throws -> CLLocation {
        guard isAuthorized else { throw LocationError.notAuthorized }
        continuation?.resume(throwing: CancellationError())
        return try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            manager.requestLocation()
            timeoutTask = Task { [weak self, timeout] in
                try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
                self?.finish(.failure(LocationError.timeout))
            }
        }
    }

    static func request(from location: CLLocation) -> LocationRequest {
        return LocationRequest(latitude: location.coordinate.latitude, longitude: location.coordinate.longitude, accuracyMeters: location.horizontalAccuracy, at: location.timestamp)
    }

    private func finish(_ result: Result<CLLocation, Error>) {
        timeoutTask?.cancel()
        timeoutTask = nil
        continuation?.resume(with: result)
        continuation = nil
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        Task { @MainActor in self.finish(.success(location)) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in self.finish(.failure(error)) }
    }
}
