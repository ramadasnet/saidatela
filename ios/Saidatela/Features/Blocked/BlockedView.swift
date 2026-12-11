import SwiftUI
import SaidatelaCore

/// Full screen "Blocked" view shown while the device is blocked or after the child hit a shield over a blocked
/// app. The "Guardian area" button reveals the guardian code form; when the shield's "Guardian unlock" button
/// requested it, the form is shown right away.
struct BlockedView: View {
    @EnvironmentObject private var model: AppModel
    @State private var showUnlock = false

    /// True when the block is caused by exhausted allowance (the only reason that offers extra-time requests).
    private var isTimeUp: Bool {
        if case .timeUp = reason { return true }
        return false
    }

    var body: some View {
        ScrollView {
            GlassGroup(spacing: 20) {
                VStack(spacing: 20) {
                    Spacer(minLength: 24)
                    summary

                    if isTimeUp {
                        if let bonuses = model.state?.bonuses {
                            TimeBonusSection(bonuses: bonuses)
                                .environmentObject(model)
                                .glassCard()
                        }
                        // With requests turned off by the guardians, the time bonuses are the only way to get more time.
                        if !(model.state?.bonuses?.timeRequests ?? true) {
                            EmptyView()
                        } else if model.state?.bonuses?.periodUsedUp ?? false {
                            Text(bonusesUsedUpMessage)
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                                .multilineTextAlignment(.center)
                        } else {
                            TimeRequestSection()
                                .environmentObject(model)
                                .glassCard()
                        }
                    }

                    GuardianAreaButton { showUnlock.toggle() }

                    if showUnlock {
                        UnlockView(onUnlocked: {
                            showUnlock = false
                            model.dismissBlocked()
                        }, onHide: { showUnlock = false })
                        .glassCard()
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                    }

                    if showsDismiss && !(model.decision?.plan.blocksEverything ?? false) {
                        Button("OK") { model.dismissBlocked() }
                            .glassButton()
                    }
                }
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .background(AuroraBackground(tint: .red))
        .animation(.easeInOut, value: showUnlock)
        .onAppear {
            // The shield's "Guardian unlock" already revealed the parent flow: show the form directly.
            if model.services.container.store.parentUnlockRequested {
                showUnlock = true
            }
        }
    }

    // MARK: - Sections

    /// Why the device is blocked, on red tinted glass.
    private var summary: some View {
        VStack(spacing: 12) {
            Image(systemName: "hand.raised.fill")
                .font(.system(size: 72))
                .symbolRenderingMode(.hierarchical)
                .foregroundStyle(.red)
            Text("Blocked")
                .font(.system(size: 44, weight: .heavy))
            Text(reason.title)
                .font(.title2.bold())
                .multilineTextAlignment(.center)
            Text(reason.message)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            details
        }
        .frame(maxWidth: .infinity)
        .glassCard(tint: .red, padding: 24)
    }

    /// Remaining time / window facts.
    private var details: some View {
        VStack(spacing: 6) {
            if let window = model.decision?.rules.window {
                Text("Allowed hours today: \(window.label)")
            }
            Text("Time left today: \(DurationFormatting.remaining(model.decision?.remainingSeconds))")
        }
        .font(.footnote)
        .foregroundStyle(.secondary)
    }

    // MARK: - Derived

    /// Reason for the block: category wide reason, else the explicit app block.
    private var reason: BlockReason {
        return model.decision?.plan.reason ?? .blockedByParents
    }

    /// Replaces "Ask for more time" while every time bonus of the period is used.
    private var bonusesUsedUpMessage: String {
        if model.state?.bonuses?.period == .week {
            return String(localized: "You used all your time bonuses this week, so you cannot ask for more time until next week.")
        }
        return String(localized: "You used all your time bonuses this month, so you cannot ask for more time until next month.")
    }

    /// True when the screen was opened after a shield interaction and can be closed again.
    private var showsDismiss: Bool {
        return model.services.container.store.parentUnlockRequested || model.services.container.store.blockEncountered
    }
}

/// Self-service time bonuses, shown only when the allowance is exhausted and the child has bonuses.
/// The server counts the bonuses across all devices and answers with the new state, which lifts the block.
private struct TimeBonusSection: View {
    @EnvironmentObject private var model: AppModel
    let bonuses: BonusStatus
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        VStack(spacing: 12) {
            Text("Time bonuses")
                .font(.headline)
            Text(statusLine)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            Button {
                use()
            } label: {
                if busy { ProgressView() } else { Text("Use a time bonus (+\(bonuses.minutes) min)").frame(maxWidth: .infinity) }
            }
            .glassButton(prominent: true, size: .regular)
            .disabled(busy || !bonuses.canUseToday)
            if let disabledReason = disabledReason {
                Text(disabledReason)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            if let error = error {
                Text(error)
                    .font(.caption)
                    .foregroundStyle(.red)
                    .multilineTextAlignment(.center)
            }
        }
    }

    /// "3 of 5 left this month · 1 more today".
    private var statusLine: String {
        if bonuses.period == .week {
            return String(localized: "\(bonuses.remaining) of \(bonuses.count) left this week · \(bonuses.availableToday) more today")
        }
        return String(localized: "\(bonuses.remaining) of \(bonuses.count) left this month · \(bonuses.availableToday) more today")
    }

    /// Why the button is disabled, nil while a bonus can be used.
    private var disabledReason: String? {
        if bonuses.periodUsedUp {
            if bonuses.period == .week { return String(localized: "All time bonuses of this week are used.") }
            return String(localized: "All time bonuses of this month are used.")
        }
        if !bonuses.canUseToday { return String(localized: "Daily limit reached. More bonuses tomorrow.") }
        return nil
    }

    /// Uses one bonus; the returned state is applied like a heartbeat response so the block lifts on its own.
    private func use() {
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                try await model.services.sync.useBonus()
                model.dismissBlocked()
            } catch let error as APIError {
                if case .unauthorized = error { return }
                self.error = error.errorDescription
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

/// "Ask parents for more time" section, shown only when the allowance is exhausted.
/// The parents receive an email with one-click approve / deny links and the request is decided exactly once.
private struct TimeRequestSection: View {
    @EnvironmentObject private var model: AppModel
    @State private var selectedMinutes = 30
    @State private var status: String?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        VStack(spacing: 12) {
            Text("Need more time?")
                .font(.headline)
            if status == nil {
                if presets.isEmpty {
                    Text("Extra-time requests are not currently available.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                } else {
                    Text("Ask your guardians: they receive an email with one-click approve and deny links.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    HStack(spacing: 8) {
                        ForEach(presets, id: \.self) { preset in
                            Button("\(preset) min") { selectedMinutes = preset }
                                .glassButton(prominent: preset == selectedMinutes, size: .regular)
                        }
                    }
                    Button {
                        ask()
                    } label: {
                        if busy { ProgressView() } else { Text("Ask guardians for \(selectedMinutes) min").frame(maxWidth: .infinity) }
                    }
                    .glassButton(prominent: true, size: .regular)
                    .disabled(busy)
                }
            } else {
                Text(statusMessage)
                    .font(.subheadline)
                    .multilineTextAlignment(.center)
                if status == "pending" {
                    Button("Check again") { refresh() }
                        .glassButton(size: .regular)
                        .disabled(busy)
                }
                if status == "denied" || status == "expired" {
                    Button("Ask again") { ask() }
                        .glassButton(size: .regular)
                        .disabled(busy)
                }
            }
            if let error = error {
                Text(error)
                    .font(.caption)
                    .foregroundStyle(.red)
            }
        }
        // Loads the current request once, then polls while it is pending and stops as soon as it is decided.
        .task(id: status) {
            if status == nil {
                selectedMinutes = presets.first ?? 0
                await loadCurrent()
            } else {
                await pollWhilePending()
            }
        }
    }

    /// Message for the current request status.
    private var statusMessage: String {
        switch status {
        case "approved": return String(localized: "Approved! Your extra time is on its way.")
        case "denied": return String(localized: "Your guardians denied the request.")
        case "expired": return String(localized: "The request expired. You can ask again.")
        default: return String(localized: "Request sent! Waiting for your guardians.")
        }
    }

    /// Choices are part of the cached device state so they remain available while offline.
    private var presets: [Int] {
        model.state?.config.extraTimePresets ?? []
    }

    /// Poll interval while waiting for the parents (docs/device-api.md: poll until the request is decided).
    private static let pollInterval: TimeInterval = 20

    /// Restores an already sent request (for example after the app restarted).
    private func loadCurrent() async {
        busy = true
        defer { busy = false }
        await refreshStatus(reportErrors: false)
    }

    /// Polls the pending request until the parents decide; the surrounding `.task` is cancelled when the
    /// view disappears, and setting `status` stops the loop on a decided request.
    private func pollWhilePending() async {
        while !Task.isCancelled, status == "pending" {
            do {
                try await Task.sleep(nanoseconds: UInt64(Self.pollInterval * 1_000_000_000))
            } catch {
                return
            }
            guard !Task.isCancelled else { return }
            await refreshStatus(reportErrors: false)
        }
    }

    /// Sends a new request for the selected amount.
    private func ask() {
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                let request = try await model.services.container.api.requestTime(TimeRequestBody(minutes: selectedMinutes))
                status = request.status
            } catch let error as APIError {
                if case .unauthorized = error {
                    model.services.sync.unlink()
                    return
                }
                self.error = error.errorDescription
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    /// Manual re-check ("Check again").
    private func refresh() {
        busy = true
        error = nil
        Task {
            defer { busy = false }
            await refreshStatus(reportErrors: true)
        }
    }

    /// Fetches the latest request of today; once decided, pulls the extra time / new allowance right away.
    private func refreshStatus(reportErrors: Bool) async {
        do {
            let request = try await model.services.container.api.currentTimeRequest()
            if let request = request, request.status != "pending" {
                model.refresh()
                await model.services.sync.sync(reason: "time-request-decided")
            }
            // `.task(id: status)` cancels this work as soon as `status` changes. Assign it after the
            // sync, or a decided request would drop the pull that brings the extra time onto the device.
            status = request?.status
        } catch let error as APIError {
            if case .unauthorized = error {
                model.services.sync.unlink()
                return
            }
            if reportErrors { self.error = error.errorDescription }
        } catch {
            // Offline: the child can still send a fresh request later.
            if reportErrors { self.error = error.localizedDescription }
        }
    }
}
