import CoreLocation
import Foundation
import SaidatelaCore

/// Core Location wrapper: low-power automatic tracking and one-shot fixes for the `locate` command.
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
    private let autoTrackingAllowed: () -> Bool
    private var continuation: CheckedContinuation<CLLocation, Error>?
    private var timeoutTask: Task<Void, Never>?
    private var monitoringSignificantChanges = false
    private(set) var automaticTrackingBlocked = false
    var onAutomaticLocation: ((CLLocation) -> Void)?

    init(timeout: TimeInterval, autoTrackingAllowed: @escaping () -> Bool) {
        self.timeout = timeout
        self.autoTrackingAllowed = autoTrackingAllowed
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        manager.distanceFilter = 100
    }

    var isAuthorized: Bool {
        let status = manager.authorizationStatus
        return CLLocationManager.locationServicesEnabled() && (status == .authorizedAlways || status == .authorized)
    }

    var isUndetermined: Bool {
        return manager.authorizationStatus == .notDetermined
    }

    /// Starts or stops low-power significant-change monitoring for the current cached state and permission.
    func reconcileAutomaticTracking(fromState: Bool = false) {
        if fromState { automaticTrackingBlocked = false }
        let shouldMonitor = !automaticTrackingBlocked && autoTrackingAllowed() && isAuthorized
        if shouldMonitor && !monitoringSignificantChanges {
            manager.startMonitoringSignificantLocationChanges()
            monitoringSignificantChanges = true
        } else if !shouldMonitor && monitoringSignificantChanges {
            stopAutomaticTracking()
        }
    }

    func stopAutomaticTracking() {
        guard monitoringSignificantChanges else { return }
        manager.stopMonitoringSignificantLocationChanges()
        monitoringSignificantChanges = false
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
            manager.desiredAccuracy = kCLLocationAccuracyBest
            manager.requestLocation()
            timeoutTask = Task { [weak self, timeout] in
                try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
                self?.finish(.failure(LocationError.timeout))
            }
        }
    }

    func blockAutomaticTracking() {
        automaticTrackingBlocked = true
        reconcileAutomaticTracking()
    }

    /// Adds a free platform-geocoded address to an accepted fix, with a bounded wait.
    @MainActor
    static func request(from location: CLLocation, trigger: String = "manual") async -> LocationRequest {
        let geocoder = CLGeocoder()
        let placemark: CLPlacemark? = await withCheckedContinuation { continuation in
            var completed = false
            let timeout = Task { @MainActor in
                do { try await Task.sleep(nanoseconds: 4_000_000_000) } catch { return }
                guard !completed else { return }
                completed = true
                geocoder.cancelGeocode()
                continuation.resume(returning: nil)
            }
            geocoder.reverseGeocodeLocation(location) { placemarks, _ in
                Task { @MainActor in
                    guard !completed else { return }
                    completed = true
                    timeout.cancel()
                    continuation.resume(returning: placemarks?.first)
                }
            }
        }
        let street = [placemark?.thoroughfare, placemark?.subThoroughfare].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
        let address = [street, placemark?.locality ?? ""].filter { !$0.isEmpty }.joined(separator: ", ")
        return LocationRequest(latitude: location.coordinate.latitude, longitude: location.coordinate.longitude, accuracyMeters: max(0, location.horizontalAccuracy), at: location.timestamp, trigger: trigger, address: address.isEmpty ? nil : String(address.prefix(200)))
    }

    private func finish(_ result: Result<CLLocation, Error>) {
        timeoutTask?.cancel()
        timeoutTask = nil
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        continuation?.resume(with: result)
        continuation = nil
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        Task { @MainActor in
            if self.continuation != nil {
                self.finish(.success(location))
            } else {
                self.onAutomaticLocation?(location)
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in self.finish(.failure(error)) }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor in self.reconcileAutomaticTracking() }
    }
}
