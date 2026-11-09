import Foundation
import CoreLocation
import SaidatelaCore

/// Pairing, heartbeats, queued reports, commands and unlinking. macOS has no push channel, so commands and
/// configuration changes arrive with the heartbeat (every minute by default).
@MainActor
final class SyncService {
    private unowned let model: AppModel
    private let log = CoreLog(category: "Sync")
    private var timer: Timer?
    private var isSyncing = false
    private var automaticLocationSending = false
    private static let guardEnabledKey = "saidatela.mac.guardWasEnabled"

    init(model: AppModel) {
        self.model = model
    }

    func start() {
        guard timer == nil else { return }
        timer = Timer.scheduledTimer(withTimeInterval: model.settings.heartbeatInterval, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self = self else { return }
                Task { await self.sync(reason: "timer") }
            }
        }
        Task { await sync(reason: "launch", fetchStateFirst: true) }
    }

    // MARK: - Pairing

    func pair(_ payload: PairingPayload) async throws {
        let store = model.store
        if let api = payload.apiBaseURL { store.apiBaseURL = api }
        let request = PairRequest(code: payload.code, platform: "macos", name: DeviceInfoProvider.name, model: DeviceInfoProvider.model, osVersion: DeviceInfoProvider.osVersion, appVersion: AppSettings.appVersion)
        let response = try await model.api.pair(request)
        model.keychain.deviceToken = response.deviceToken
        store.usageLedger = UsageLedger(date: response.state.allowance.date)
        store.notificationFlags = NotificationFlags(date: response.state.allowance.date)
        log.info("Paired as device \(response.state.device.id)")
        await handle(state: response.state)
        model.backgroundGuard.register()
        model.startServices()
    }

    // MARK: - Heartbeat

    func sync(reason: String, fetchStateFirst: Bool = false) async {
        guard model.isPaired else { return }
        if let wait = model.api.retryAfterRemaining(forPath: "/api/device/heartbeat") {
            log.info("Sync (\(reason)) skipped, rate limited for \(wait) more seconds")
            model.lastError = APIError.rateLimited(retryAfterSeconds: wait).errorDescription
            return
        }
        guard !isSyncing else { return }
        isSyncing = true
        model.isSyncing = true
        defer {
            isSyncing = false
            model.isSyncing = false
            model.refresh()
        }
        checkGuard()
        await flushQueues()
        guard model.isPaired else { return }
        do {
            if fetchStateFirst {
                let initial = try await model.api.fetchState()
                await handle(state: initial)
            }
            let request = await buildHeartbeat()
            let state = try await model.api.heartbeat(request)
            model.store.lastHeartbeatAt = Date()
            await handle(state: state)
            model.lastError = nil
        } catch APIError.unauthorized {
            log.warning("Device unlinked by the server (401)")
            await unlink()
        } catch {
            // Enforcement keeps working from the cached state.
            model.lastError = (error as? APIError)?.errorDescription ?? error.localizedDescription
            log.warning("Sync failed: \(error.localizedDescription)")
            model.enforcer.enforce()
        }
    }

    /// Uses one time bonus (online only, never queued) and applies the returned state right away.
    func useBonus() async throws {
        while isSyncing {
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        isSyncing = true
        defer {
            isSyncing = false
            model.refresh()
        }
        do {
            let state = try await model.api.useBonus()
            await handle(state: state, reportedUsage: false)
        } catch APIError.unauthorized {
            await unlink()
            throw APIError.unauthorized
        }
    }

    private func buildHeartbeat() async -> HeartbeatRequest {
        let store = model.store
        let now = Date()
        let clock = FamilyClock(identifier: store.deviceState?.timezone ?? TimeZone.current.identifier)
        let ledger = (store.usageLedger ?? UsageLedger(date: clock.localDate(now))).rolled(to: clock.localDate(now))
        store.usageLedger = ledger
        let protection = store.deviceState.map { ProtectionResolver.resolve(server: $0.protection, local: store.localProtection, now: now).report }
        let missing = await missingPermissions()
        model.missingPermissions = missing
        let privacyMode = store.deviceState?.config.privacyMode == true
        return HeartbeatRequest(date: ledger.date, usedSecondsToday: ledger.usedSeconds, foregroundApp: model.enforcer.foregroundAppId, batteryLevel: DeviceInfoProvider.batteryLevel, network: privacyMode ? nil : model.network.networkInfo, vpn: privacyMode ? nil : model.network.vpnInfo, protection: protection, appVersion: AppSettings.appVersion, osVersion: DeviceInfoProvider.osVersion, missingPermissions: missing)
    }

    /// Permission keys shown on the dashboard device card (`dashboard.devices.permissions.*`).
    func missingPermissions() async -> [String] {
        var missing: [String] = []
        if !(await model.notifier.isAuthorized()) { missing.append("notifications") }
        if !model.location.isAuthorized { missing.append("location") }
        if let config = model.store.deviceState?.config.nextDns, config.isEffective, let code = config.code, await model.nextDns.status() != .active(code: code) {
            missing.append("next_dns")
        }
        if model.isAdministrator { missing.append("standard_account") }
        if !model.backgroundGuard.isEnabled { missing.append("background_service") }
        return missing
    }

    /// Reports `service_stopped` tampering once when the approved guard daemon is turned off.
    private func checkGuard() {
        let defaults = UserDefaults.standard
        let enabled = model.backgroundGuard.isEnabled
        if defaults.bool(forKey: Self.guardEnabledKey) && !enabled {
            try? model.store.enqueue(event: DeviceEvent(type: .protectionDisabled, data: DeviceEventData(method: "service_stopped")))
            log.warning("The guard daemon was turned off")
        }
        defaults.set(enabled, forKey: Self.guardEnabledKey)
    }

    // MARK: - State

    /// Persists the state, reconciles the ledger, re-enforces and runs the commands.
    func handle(state: DeviceState, reportedUsage: Bool = true) async {
        let store = model.store
        let now = Date()
        let clock = FamilyClock(identifier: state.timezone)
        store.deviceState = state
        model.location.reconcileAutomaticTracking(fromState: true)
        let ledger = (store.usageLedger ?? UsageLedger(date: clock.localDate(now))).rolled(to: clock.localDate(now))
        store.usageLedger = ledger.synced(with: state.allowance, reportedUsage: reportedUsage)
        model.refresh()
        model.enforcer.enforce()
        model.enforcer.scheduleWindowAlerts()
        await model.nextDns.apply(state.config.nextDns)
        await handleCommands(state.commands)
        if let last = store.lastAppsReportAt, now.timeIntervalSince(last) < 86400 {
            // Reported today already.
        } else {
            await reportApps()
        }
    }

    private func handleCommands(_ commands: [DeviceCommand]) async {
        for command in commands {
            let result: AckRequest
            switch command.type {
            case .locate:
                result = await locate()
            case .sync:
                result = .ok
            case .extraTime:
                // The server repeats a command until its ack lands: notify only once per command id.
                if model.store.markCommandHandled(command.id) {
                    model.notifier.postExtraTime(minutes: command.payload.minutes ?? 0)
                }
                result = .ok
            case .reactivate:
                model.store.localProtection = nil
                model.enforcer.enforce()
                result = .ok
            case .unknown:
                result = .failed("Unsupported command type")
            }
            do {
                try await model.api.acknowledge(commandId: command.id, result)
            } catch APIError.unauthorized {
                await unlink()
                return
            } catch APIError.rateLimited {
                log.warning("Commands not acked yet, rate limited")
                return
            } catch {
                log.warning("Could not ack command \(command.id): \(error.localizedDescription)")
            }
        }
    }

    private func locate() async -> AckRequest {
        do {
            let fix = try await model.location.requestOneShot()
            let response = try await model.api.sendLocation(await LocationService.request(from: fix, trigger: "manual"))
            // The server compares automatic fixes against its latest position, so the movement baseline follows it.
            if response.ignored != true {
                let previous = model.store.lastAutoLocation
                model.store.lastAutoLocation = AutoLocationFix(at: previous?.at ?? Date(timeIntervalSince1970: 0), latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude, accuracyMeters: max(0, fix.horizontalAccuracy))
            }
            return .ok
        } catch {
            return .failed(error.localizedDescription)
        }
    }

    /// Applies the shared interval and movement guard before sending an automatic fix.
    func sendAutomaticLocation(_ fix: CLLocation) async {
        guard model.isPaired, model.store.deviceState?.config.autoLocation == true, !model.location.automaticTrackingBlocked, model.location.isAuthorized, !automaticLocationSending else { return }
        let now = Date()
        let accuracy = max(0, fix.horizontalAccuracy)
        guard AutoLocationGuard.shouldSend(now: now, previous: model.store.lastAutoLocation, latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude, accuracyMeters: accuracy) else { return }
        automaticLocationSending = true
        defer { automaticLocationSending = false }
        do {
            // Only an accepted fix becomes the baseline: the server may have ignored it.
            let request = await LocationService.request(from: fix, trigger: "auto")
            guard model.store.deviceState?.config.autoLocation == true, !model.location.automaticTrackingBlocked else { return }
            let response = try await model.api.sendLocation(request)
            if response.ignored == true && (response.reason == "plan" || response.reason == "privacy_mode") {
                model.location.blockAutomaticTracking()
            }
            if response.ignored != true {
                model.store.lastAutoLocation = AutoLocationFix(at: now, latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude, accuracyMeters: accuracy)
            }
        } catch APIError.unauthorized {
            await unlink()
        } catch {
            log.warning("Automatic location report failed: \(error.localizedDescription)")
        }
    }

    /// Full installed app list (bundle identifiers), at least once a day and right after pairing.
    func reportApps() async {
        let apps = await Task.detached(priority: .utility) { AppInventory.scan() }.value
        do {
            _ = try await model.api.replaceApps(apps)
            model.store.lastAppsReportAt = Date()
            log.info("Reported \(apps.count) apps")
        } catch APIError.unauthorized {
            await unlink()
        } catch {
            log.warning("Apps report failed: \(error.localizedDescription)")
        }
    }

    // MARK: - Queues

    /// Sends the queued protection reports and timeline events; stops at the first transport failure.
    func flushQueues() async {
        guard model.isPaired else { return }
        let store = model.store
        while let report = store.pendingProtectionReports.first {
            do {
                _ = try await model.api.setProtection(report)
                _ = try store.dequeue(protectionReport: report)
            } catch APIError.unauthorized {
                await unlink()
                return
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
            let response = try await model.api.sendEvents(events)
            try store.removeEvents(withIds: Set(events.map(\.id)))
            log.info("Sent \(response.accepted) events")
        } catch APIError.unauthorized {
            await unlink()
        } catch {
            log.warning("Events not sent yet: \(error.localizedDescription)")
        }
    }

    // MARK: - Unlink

    /// Removes every protection and every local trace of the pairing, then returns to the pairing screen.
    func unlink() async {
        log.warning("Unlinking device")
        model.stopServices()
        model.notifier.cancelAll()
        model.keychain.deviceToken = nil
        model.store.clearAll()
        model.lastError = nil
        await model.nextDns.remove()
        model.backgroundGuard.unregister()
        model.refresh()
    }
}
