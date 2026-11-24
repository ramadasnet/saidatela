import Foundation
import CoreLocation
import UserNotifications
import SaidatelaCore

/// Talks to the device API: pairing, state + heartbeat sync, command handling, offline queues and unlinking.
/// Every received state goes through `handle(state:)` which persists it and re-applies enforcement.
@MainActor
final class SyncService {
    private let container: SharedContainer
    private let enforcer: Enforcer
    private let scheduler: ActivityScheduler
    private let screenTime: ScreenTimeAuthorization
    private let network: NetworkMonitor
    private let location: LocationService
    private let nextDns: NextDnsService
    private let log = CoreLog(category: "Sync")

    /// True while a sync is in flight (syncs are coalesced).
    private(set) var isSyncing = false
    /// Last sync error message for the UI, nil when the last sync succeeded.
    private(set) var lastError: String?
    private var protectionIncompleteNotified = false
    private var automaticLocationSending = false

    // MARK: - Init

    init(container: SharedContainer, enforcer: Enforcer, scheduler: ActivityScheduler, screenTime: ScreenTimeAuthorization, network: NetworkMonitor, location: LocationService, nextDns: NextDnsService) {
        self.container = container
        self.enforcer = enforcer
        self.scheduler = scheduler
        self.screenTime = screenTime
        self.network = network
        self.location = location
        self.nextDns = nextDns
    }

    // MARK: - Pairing

    /// Pairs the device with a code, stores the token and the initial state, then reports the (empty) app list.
    func pair(_ payload: PairingPayload) async throws -> DeviceState {
        let store = container.store
        if let api = payload.apiBaseURL {
            store.apiBaseURL = api
        }
        let request = PairRequest(code: payload.code, name: DeviceInfoProvider.name, model: DeviceInfoProvider.model, osVersion: DeviceInfoProvider.osVersion, appVersion: AppSettings.appVersion, pushToken: store.pushToken)
        let response = try await container.api.pair(request)
        container.keychain.deviceToken = response.deviceToken
        store.usageLedger = UsageLedger(date: response.state.allowance.date)
        store.notificationFlags = NotificationFlags(date: response.state.allowance.date)
        await handle(state: response.state)
        log.info("Paired as device \(response.state.device.id)")

        // iOS cannot enumerate apps: the contract asks for one empty PUT after pairing.
        await reportApps()
        await sync(reason: "pairing")
        return response.state
    }

    // MARK: - Sync

    /// Heartbeat (optionally preceded by a state fetch) and full handling of the returned state.
    func sync(reason: String, fetchStateFirst: Bool = false) async {
        guard container.isPaired else { return }
        location.reconcileEnforcementTracking()
        if let wait = container.api.retryAfterRemaining(forPath: "/api/device/heartbeat") {
            // Honoring a previous 429 on the heartbeat: the sync is skipped, while other paths (protection
            // reports, acks) keep their own independent backoffs inside APIClient.
            log.info("Sync (\(reason)) skipped, rate limited for \(wait) more seconds")
            lastError = APIError.rateLimited(retryAfterSeconds: wait).errorDescription
            return
        }
        guard !isSyncing else {
            log.info("Sync (\(reason)) skipped, another sync is running")
            return
        }
        isSyncing = true
        defer {
            isSyncing = false
            NotificationCenter.default.post(name: .saidatelaDidUpdate, object: nil)
        }
        log.info("Sync started: \(reason)")

        checkAuthorization()
        await flushQueues()
        guard container.isPaired else { return }

        do {
            if fetchStateFirst {
                let state = try await container.api.fetchState()
                await handle(state: state)
            }
            let request = await buildHeartbeat()
            let state = try await container.api.heartbeat(request)
            container.store.lastHeartbeatAt = Date()
            await handle(state: state)
            lastError = nil
        } catch APIError.unauthorized {
            log.warning("Device unlinked by the server (401)")
            unlink()
        } catch APIError.rateLimited(let retryAfter) {
            let error = APIError.rateLimited(retryAfterSeconds: retryAfter)
            lastError = error.errorDescription
            log.warning("Rate limited, backing off \(retryAfter.map { String($0) } ?? "default")s")
            // Enforcement keeps working from the cached state.
            enforcer.enforce()
        } catch {
            lastError = error.localizedDescription
            log.warning("Sync failed: \(error.localizedDescription)")
            // Enforcement keeps working from the cached state.
            enforcer.enforce()
        }
    }

    /// Uses one time bonus (online only, never queued) and applies the returned state like a heartbeat
    /// response, so the time block lifts right away. A `401` unlinks the device; other errors are rethrown.
    func useBonus() async throws {
        // Waits for a running sync: an older heartbeat response must not overwrite the bonus state.
        while isSyncing {
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        isSyncing = true
        defer {
            isSyncing = false
            NotificationCenter.default.post(name: .saidatelaDidUpdate, object: nil)
        }
        do {
            let state = try await container.api.useBonus()
            await handle(state: state, reportedUsage: false)
        } catch APIError.unauthorized {
            log.warning("Device unlinked by the server (401)")
            unlink()
            throw APIError.unauthorized
        }
    }

    /// Heartbeat body from the local ledger, device facts and network monitors.
    private func buildHeartbeat() async -> HeartbeatRequest {
        let decision = enforcer.enforce()
        let clock = container.familyClock
        let ledger = container.store.usageLedger ?? UsageLedger(date: clock.localDate(Date()))
        return HeartbeatRequest(
            date: ledger.date,
            usedSecondsToday: ledger.usedSeconds,
            foregroundApp: nil,
            batteryLevel: DeviceInfoProvider.batteryLevel,
            network: container.store.deviceState?.config.privacyMode == true ? nil : network.networkInfo,
            vpn: container.store.deviceState?.config.privacyMode == true ? nil : network.vpnInfo,
            protection: decision?.protection.report,
            appVersion: AppSettings.appVersion,
            osVersion: DeviceInfoProvider.osVersion,
            missingPermissions: await missingPermissions()
        )
    }

    private func missingPermissions() async -> [String] {
        var missing: [String] = []
        if !screenTime.isApproved {
            missing.append("screen_time")
        }
        let notificationStatus = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        if notificationStatus != .authorized && notificationStatus != .provisional && notificationStatus != .ephemeral {
            missing.append("notifications")
        }
        switch location.authorizationStatus {
        case .authorizedAlways:
            break
        case .authorizedWhenInUse:
            missing.append("background_location")
        default:
            missing.append("location")
        }
        if let config = container.store.deviceState?.config.nextDns, config.isEffective, let code = config.code, await nextDns.status() != .active(code: code) {
            missing.append("next_dns")
        }
        return missing
    }

    /// Detects a revoked Screen Time authorization (tamper) and notifies once.
    private func checkAuthorization() {
        let revoked = !screenTime.isApproved
        let wasRevoked = container.store.authorizationRevoked
        container.store.authorizationRevoked = revoked
        if revoked && !protectionIncompleteNotified && !wasRevoked && container.store.onboardingCompleted {
            container.notifier.post(.protectionIncomplete)
            protectionIncompleteNotified = true
            do {
                try container.store.enqueue(event: DeviceEvent(
                    type: .protectionDisabled,
                    data: DeviceEventData(method: "authorization_revoked")
                ))
            } catch {
                log.warning("Could not queue the authorization event: \(error.localizedDescription)")
            }
            log.warning("Screen Time authorization is not approved: protection incomplete")
        }
        if !revoked {
            protectionIncompleteNotified = false
        }
    }

    // MARK: - State handling

    /// Persists the state, reconciles the ledger, re-enforces, refreshes schedules/notifications/DNS and runs commands.
    /// `reportedUsage` is false for a response to a request that did not send the local usage (a bonus).
    func handle(state: DeviceState, reportedUsage: Bool = true) async {
        let store = container.store
        let now = Date()
        let clock = FamilyClock(identifier: state.timezone)

        store.deviceState = state
        location.reconcileAutomaticTracking(fromState: true)
        let ledger = (store.usageLedger ?? UsageLedger(date: clock.localDate(now))).rolled(to: clock.localDate(now))
        store.usageLedger = ledger.synced(with: state.allowance, reportedUsage: reportedUsage)
        container.selections.pruneSchedules(keeping: state.config.schedules.map { $0.id })

        // Server side pause with a timer: make sure the device wakes up to re-enable.
        if !state.protection.active, let reactivateAt = state.protection.reactivateAt, reactivateAt > now, store.localProtection == nil {
            scheduler.scheduleReactivation(at: reactivateAt)
        }

        // Shields, thresholds and window alerts are all re-resolved for the current family day.
        guard enforcer.refreshPlan(now: now) != nil else { return }
        await nextDns.apply(state.config.nextDns)

        await handleCommands(state.commands)

        // The contract asks for the app list at least once a day (always empty on iOS).
        if let last = store.lastAppsReportAt, now.timeIntervalSince(last) < 86400 {
            // Reported recently.
        } else {
            await reportApps()
        }
        NotificationCenter.default.post(name: .saidatelaDidUpdate, object: nil)
    }

    // MARK: - Commands

    /// Executes and acknowledges every pending command.
    private func handleCommands(_ commands: [DeviceCommand]) async {
        for command in commands {
            let result: AckRequest
            switch command.type {
            case .locate:
                result = await locate()
            case .sync:
                result = .ok
            case .extraTime:
                let minutes = command.payload.minutes ?? 0
                // The server repeats a command until its ack lands: notify only once per command id.
                if container.store.markCommandHandled(command.id) {
                    container.notifier.postExtraTime(minutes: minutes)
                }
                result = .ok
            case .reactivate:
                container.store.localProtection = nil
                scheduler.cancelReactivation()
                enforcer.enforce()
                result = .ok
            case .unknown:
                result = .failed("Unsupported command type")
            }
            do {
                try await container.api.acknowledge(commandId: command.id, result)
            } catch APIError.unauthorized {
                unlink()
                return
            } catch APIError.rateLimited {
                // Backing off: the commands stay pending server side and are acked on the next sync.
                log.warning("Commands not acked yet, rate limited")
                return
            } catch {
                log.warning("Could not ack command \(command.id): \(error.localizedDescription)")
            }
        }
    }

    /// One-shot location for the `locate` command.
    private func locate() async -> AckRequest {
        do {
            let fix = try await location.requestOneShot()
            let response = try await container.api.sendLocation(await LocationService.request(from: fix, trigger: "manual"))
            // The server compares automatic fixes against its latest position, so the movement baseline follows it.
            if response.ignored != true {
                let previous = container.store.lastAutoLocation
                container.store.lastAutoLocation = AutoLocationFix(at: previous?.at ?? Date(timeIntervalSince1970: 0), latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude, accuracyMeters: max(0, fix.horizontalAccuracy))
            }
            return .ok
        } catch {
            return .failed(error.localizedDescription)
        }
    }

    /// Applies the client-side interval and movement guard before sending a background fix.
    func sendAutomaticLocation(_ fix: CLLocation) async {
        guard container.isPaired, container.store.deviceState?.config.autoLocation == true, !location.automaticTrackingBlocked, location.authorizationStatus == .authorizedAlways, !automaticLocationSending else { return }
        let now = Date()
        let accuracy = max(0, fix.horizontalAccuracy)
        guard AutoLocationGuard.shouldSend(now: now, previous: container.store.lastAutoLocation, latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude, accuracyMeters: accuracy) else { return }
        automaticLocationSending = true
        defer { automaticLocationSending = false }
        do {
            // Only an accepted fix becomes the baseline: the server may have ignored it.
            let request = await LocationService.request(from: fix, trigger: "auto")
            guard container.store.deviceState?.config.autoLocation == true, !location.automaticTrackingBlocked else { return }
            let response = try await container.api.sendLocation(request)
            if response.ignored == true && (response.reason == "plan" || response.reason == "privacy_mode") {
                location.blockAutomaticTracking()
            }
            if response.ignored != true {
                container.store.lastAutoLocation = AutoLocationFix(at: now, latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude, accuracyMeters: accuracy)
            }
        } catch APIError.unauthorized {
            unlink()
        } catch {
            log.warning("Automatic location report failed: \(error.localizedDescription)")
        }
    }

    // MARK: - Queues

    /// Sends the queued protection reports and timeline events; stops at the first transport failure.
    func flushQueues() async {
        guard container.isPaired else { return }
        let store = container.store

        while let report = store.pendingProtectionReports.first {
            do {
                _ = try await container.api.setProtection(report)
                _ = try store.dequeue(protectionReport: report)
            } catch APIError.unauthorized {
                unlink()
                return
            } catch APIError.rateLimited {
                // This path is limited on its own. Timeline events still go out on /events.
                log.warning("Protection reports not sent yet, rate limited")
                break
            } catch {
                log.warning("Protection report not sent yet: \(error.localizedDescription)")
                break
            }
        }

        let pendingEvents = store.pendingEvents
        let privacyMode = store.deviceState?.config.privacyMode == true
        if privacyMode {
            let suppressed = pendingEvents.filter { $0.type == .wifiConnected || $0.type == .vpnConnected }
            if !suppressed.isEmpty {
                try? store.removeEvents(withIds: Set(suppressed.map(\.id)))
            }
        }
        let events = privacyMode ? pendingEvents.filter { $0.type != .wifiConnected && $0.type != .vpnConnected } : pendingEvents
        guard !events.isEmpty else { return }
        do {
            let response = try await container.api.sendEvents(events)
            // Event ids survive encode/decode, so exactly the sent batch is removed in one atomic step even
            // when the monitor extension enqueued more events while this batch was in flight.
            try store.removeEvents(withIds: Set(events.map(\.id)))
            log.info("Sent \(response.accepted) events")
        } catch APIError.unauthorized {
            unlink()
        } catch APIError.rateLimited {
            log.warning("Events not sent yet, rate limited")
        } catch {
            log.warning("Events not sent yet: \(error.localizedDescription)")
        }
    }

    // MARK: - Misc endpoints

    /// `PUT /api/device/apps` with an empty list (iOS cannot enumerate apps).
    private func reportApps() async {
        do {
            _ = try await container.api.replaceApps([])
            container.store.lastAppsReportAt = Date()
        } catch APIError.unauthorized {
            unlink()
        } catch {
            log.warning("Apps report failed: \(error.localizedDescription)")
        }
    }

    /// Registers the FCM token with the server (no-op until paired; the token is sent with the pairing otherwise).
    func registerPushToken(_ token: String) async {
        guard container.isPaired else { return }
        do {
            try await container.api.registerPushToken(PushTokenRequest(token: token))
            log.info("Push token registered")
        } catch APIError.unauthorized {
            unlink()
        } catch {
            log.warning("Push token registration failed: \(error.localizedDescription)")
        }
    }

    // MARK: - Unlink

    /// Removes every protection and every local trace of the pairing, then returns to the pairing screen.
    func unlink() {
        log.warning("Unlinking device")
        container.shields.clearAll()
        scheduler.stopAll()
        container.notifier.cancelAll()
        container.keychain.removeAll()
        container.selections.clearAll()
        container.store.clearAll()
        location.reconcileAutomaticTracking()
        lastError = nil
        Task { await nextDns.remove() }
        NotificationCenter.default.post(name: .saidatelaDidUnlink, object: nil)
    }
}
