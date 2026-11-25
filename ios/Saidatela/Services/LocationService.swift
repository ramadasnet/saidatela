import Foundation
import CoreLocation
import SaidatelaCore

/// Battery-friendly significant-change monitoring and one-shot fixes for the `locate` command.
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
    private let enforcementManager = CLLocationManager()
    private let settings: AppSettings
    private let autoTrackingAllowed: () -> Bool
    typealias EnforcementTrackingPlan = (wakeOnMovement: Bool, precise: Bool, nextCheck: Date?)
    private let enforcementTrackingPlan: (Date) -> EnforcementTrackingPlan?
    private let locationSchedules: () -> [LocationSchedule]
    private let log = CoreLog(category: "Location")
    private var continuation: CheckedContinuation<CLLocation, Error>?
    /// Callers waiting for the answer to the "when in use" prompt (repeated taps share one prompt).
    private var authorizationContinuations: [CheckedContinuation<CLAuthorizationStatus, Never>] = []
    private var timeoutTask: Task<Void, Never>?
    private var monitoringSignificantChanges = false
    private var monitoringEnforcement = false
    private var monitoringEnforcementWakeups = false
    /// Geometry of the last registered schedule regions: renaming a schedule or changing its hours keeps the geofences.
    private var scheduleRegionGeometry: [ScheduleRegionGeometry]?
    private var enforcementTimer: Timer?
    private(set) var automaticTrackingBlocked = false
    var onAutomaticLocation: ((CLLocation) -> Void)?
    var onEnforcementLocation: ((LocationFix?) -> Void)?

    // MARK: - Init

    init(settings: AppSettings, autoTrackingAllowed: @escaping () -> Bool, enforcementTrackingPlan: @escaping (Date) -> EnforcementTrackingPlan?, locationSchedules: @escaping () -> [LocationSchedule]) {
        self.settings = settings
        self.autoTrackingAllowed = autoTrackingAllowed
        self.enforcementTrackingPlan = enforcementTrackingPlan
        self.locationSchedules = locationSchedules
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        manager.distanceFilter = 100
        manager.pausesLocationUpdatesAutomatically = true
        enforcementManager.delegate = self
        enforcementManager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        enforcementManager.distanceFilter = kCLDistanceFilterNone
        enforcementManager.pausesLocationUpdatesAutomatically = false
        enforcementManager.allowsBackgroundLocationUpdates = true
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

    /// Starts low-power significant-change monitoring only when the server allows automatic tracking.
    func reconcileAutomaticTracking(fromState: Bool = false) {
        if fromState { automaticTrackingBlocked = false }
        let shouldMonitor = !automaticTrackingBlocked && autoTrackingAllowed() && authorizationStatus == .authorizedAlways
        if shouldMonitor && !monitoringSignificantChanges {
            manager.startMonitoringSignificantLocationChanges()
            monitoringSignificantChanges = true
            log.info("Started significant-change location monitoring")
        } else if !shouldMonitor && monitoringSignificantChanges {
            manager.stopMonitoringSignificantLocationChanges()
            monitoringSignificantChanges = false
            log.info("Stopped automatic location monitoring")
        }
        reconcileEnforcementTracking()
    }

    func reconcileEnforcementTracking() {
        applyEnforcementTrackingPlan(enforcementTrackingPlan(Date()))
    }

    private func applyEnforcementTrackingPlan(_ plan: EnforcementTrackingPlan?) {
        let authorized = authorizationStatus == .authorizedAlways && enforcementManager.accuracyAuthorization == .fullAccuracy
        let shouldMonitor = authorized && plan?.precise == true
        let wakeOnMovement = authorized && !shouldMonitor && plan?.wakeOnMovement == true && CLLocationManager.significantLocationChangeMonitoringAvailable()
        syncScheduleRegions(enabled: authorized && plan?.wakeOnMovement == true)
        if monitoringEnforcementWakeups && !wakeOnMovement {
            enforcementManager.stopMonitoringSignificantLocationChanges()
            monitoringEnforcementWakeups = false
        }
        if shouldMonitor && !monitoringEnforcement {
            monitoringEnforcement = true
            enforcementManager.startUpdatingLocation()
        } else if !shouldMonitor {
            if monitoringEnforcement {
                monitoringEnforcement = false
                enforcementManager.stopUpdatingLocation()
            }
            onEnforcementLocation?(nil)
        }
        if wakeOnMovement && !monitoringEnforcementWakeups {
            monitoringEnforcementWakeups = true
            enforcementManager.startMonitoringSignificantLocationChanges()
        }

        let nextCheck = authorized ? plan?.nextCheck : nil
        if enforcementTimer?.fireDate != nextCheck {
            enforcementTimer?.invalidate()
            enforcementTimer = nil
            if let nextCheck {
                let timer = Timer(fire: nextCheck, interval: 0, repeats: false) { [weak self] _ in
                    self?.reconcileEnforcementTracking()
                }
                enforcementTimer = timer
                RunLoop.main.add(timer, forMode: .common)
            }
        }
    }

    /// Registers the location schedule areas with iOS: standard updates stop when the process ends and significant
    /// changes do not fire for small moves, while a region entry or exit relaunches the app (see `handleLocationLaunch`)
    /// so a fresh fix can lift or restore the block.
    private func syncScheduleRegions(enabled: Bool) {
        let rules = enabled && CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self)
            ? Array(locationSchedules().prefix(Self.maxScheduleRegions))
            : []
        let geometry = rules.map { ScheduleRegionGeometry(id: $0.id, latitude: $0.latitude, longitude: $0.longitude, radiusMeters: $0.radiusMeters) }
        let rulesChanged = scheduleRegionGeometry != geometry
        scheduleRegionGeometry = geometry
        let monitored = enforcementManager.monitoredRegions.filter { $0.identifier.hasPrefix(Self.scheduleRegionPrefix) }
        let monitoredIDs = rulesChanged ? [] : Set(monitored.map(\.identifier))
        var desired: [String: CLCircularRegion] = [:]
        for rule in rules {
            let identifier = Self.scheduleRegionPrefix + rule.id
            guard !monitoredIDs.contains(identifier) else { continue }
            let center = CLLocationCoordinate2D(latitude: rule.latitude, longitude: rule.longitude)
            let radius = min(Double(rule.radiusMeters), enforcementManager.maximumRegionMonitoringDistance)
            let region = CLCircularRegion(center: center, radius: radius, identifier: identifier)
            region.notifyOnEntry = true
            region.notifyOnExit = true
            desired[identifier] = region
        }
        for region in monitored where rulesChanged {
            guard let wanted = desired[region.identifier], let current = region as? CLCircularRegion,
                  current.center.latitude == wanted.center.latitude, current.center.longitude == wanted.center.longitude,
                  current.radius == wanted.radius else {
                enforcementManager.stopMonitoring(for: region)
                continue
            }
            desired.removeValue(forKey: region.identifier)
        }
        for region in desired.values {
            enforcementManager.startMonitoring(for: region)
        }
    }

    /// Reconnects the manager after iOS relaunches the process for significant location changes.
    func handleLocationLaunch() {
        manager.delegate = self
        reconcileAutomaticTracking()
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
            manager.desiredAccuracy = kCLLocationAccuracyBest
            self.timeoutTask = Task { [weak self] in
                try? await Task.sleep(nanoseconds: UInt64((self?.settings.locationTimeout ?? 20) * 1_000_000_000))
                self?.finish(.failure(LocationError.timeout))
            }
            manager.requestLocation()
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

    /// Completes the pending request exactly once.
    @MainActor
    private func finish(_ result: Result<CLLocation, Error>) {
        timeoutTask?.cancel()
        timeoutTask = nil
        guard let continuation = continuation else { return }
        self.continuation = nil
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        continuation.resume(with: result)
    }

    // MARK: - CLLocationManagerDelegate

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        if manager === enforcementManager {
            let wasMonitoring = monitoringEnforcement
            reconcileEnforcementTracking()
            guard wasMonitoring && monitoringEnforcement else { return }
            onEnforcementLocation?(LocationFix(latitude: location.coordinate.latitude, longitude: location.coordinate.longitude, accuracyMeters: location.horizontalAccuracy, at: location.timestamp))
            return
        }
        if continuation != nil {
            Task { @MainActor in finish(.success(location)) }
        } else {
            onAutomaticLocation?(location)
        }
    }

    func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
        guard region.identifier.hasPrefix(Self.scheduleRegionPrefix) else { return }
        // The app may just have been relaunched for this event: restart precise updates for a fresh fix.
        reconcileEnforcementTracking()
    }

    func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
        guard region.identifier.hasPrefix(Self.scheduleRegionPrefix) else { return }
        reconcileEnforcementTracking()
    }

    func locationManager(_ manager: CLLocationManager, monitoringDidFailFor region: CLRegion?, withError error: Error) {
        scheduleRegionGeometry = nil
        log.error("Location schedule region monitoring failed: \(error.localizedDescription)")
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        if manager === enforcementManager {
            onEnforcementLocation?(nil)
            return
        }
        let mapped: LocationError = (error as? CLError)?.code == .denied ? .denied : .unavailable(error.localizedDescription)
        Task { @MainActor in finish(.failure(mapped)) }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        log.info("Location authorization changed: \(manager.authorizationStatus.rawValue)")
        let status = manager.authorizationStatus
        reconcileAutomaticTracking()
        guard status != .notDetermined else { return }
        Task { @MainActor in
            let waiting = authorizationContinuations
            authorizationContinuations = []
            waiting.forEach { $0.resume(returning: status) }
        }
    }

    private static let scheduleRegionPrefix = "saidatela.schedule."
    private static let maxScheduleRegions = 20

    /// What a schedule region depends on: its identifier, center and radius.
    private struct ScheduleRegionGeometry: Equatable {
        let id: String
        let latitude: Double
        let longitude: Double
        let radiusMeters: Int
    }
}
