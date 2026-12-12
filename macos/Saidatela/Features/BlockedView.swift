import SaidatelaCore
import SwiftUI

/// Card shown on the full screen overlay: why the Mac or the app is blocked, time bonuses and extra-time requests
/// when the allowance is used up, and the guardian area.
struct BlockedView: View {
    let mode: OverlayMode
    @EnvironmentObject private var model: AppModel
    @State private var showGuardian = false

    var body: some View {
        GlassGroup(spacing: 20) {
            VStack(spacing: 20) {
                if showGuardian {
                    GuardianView { showGuardian = false }
                        .glassCard()
                } else {
                    summary.glassCard(tint: .orange)
                    if mode.reason.isTimeUp, model.decision?.protection.active ?? false {
                        if let bonuses = model.state?.bonuses {
                            TimeBonusSection(bonuses: bonuses).glassCard()
                        }
                        // With requests turned off by the guardians, the time bonuses are the only way to get more time.
                        if !(model.state?.bonuses?.timeRequests ?? true) {
                            EmptyView()
                        } else if model.state?.bonuses?.periodUsedUp ?? false {
                            Text(bonusesUsedUpMessage).font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center)
                        } else if !(model.state?.config.extraTimePresets.isEmpty ?? true) {
                            TimeRequestSection().glassCard()
                        }
                    }
                    HStack {
                        Button { showGuardian = true } label: { Label("Guardian area", systemImage: "lock.shield") }
                            .glassButton()
                        if case .app = mode {
                            Spacer()
                            Button("OK") { model.overlay.hide() }
                                .glassButton(prominent: true)
                                .keyboardShortcut(.defaultAction)
                        }
                    }
                }
            }
        }
        .animation(.smooth, value: showGuardian)
    }

    private var summary: some View {
        VStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 52))
                .symbolRenderingMode(.hierarchical)
                .foregroundStyle(.orange)
            Text(mode.reason.title).font(.largeTitle.bold()).multilineTextAlignment(.center)
            if case .app(_, let name) = mode {
                Text(String(localized: "\(name) was closed.")).font(.headline)
            }
            Text(mode.reason.message).foregroundStyle(.secondary).multilineTextAlignment(.center)
            if let window = model.decision?.rules.window {
                Text(String(localized: "Allowed hours today: \(window.label)")).font(.callout)
            }
            if !mode.reason.isTimeUp, let remaining = model.decision?.remainingSeconds {
                Text(String(localized: "Time left today: \(DurationFormatting.remaining(remaining))")).font(.callout)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private var icon: String {
        switch mode.reason {
        case .core(.timeUp): return "hourglass.bottomhalf.filled"
        case .core(.outsideAllowedHours): return "moon.stars.fill"
        case .core(.manualBlock): return "lock.fill"
        case .core(.schedule): return "calendar.badge.clock"
        case .settingsBlocked: return "gearshape.fill"
        default: return "hand.raised.fill"
        }
    }

    private var bonusesUsedUpMessage: String {
        if model.state?.bonuses?.period == .week {
            return String(localized: "You used all your time bonuses this week, so you cannot ask for more time until next week.")
        }
        return String(localized: "You used all your time bonuses this month, so you cannot ask for more time until next month.")
    }
}

/// Self-service time bonuses. The server counts them across all devices and answers with the new state.
private struct TimeBonusSection: View {
    let bonuses: BonusStatus
    @EnvironmentObject private var model: AppModel
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            CardHeader(title: "Time bonuses", systemImage: "gift")
            Text(BonusText.summary(bonuses)).font(.callout).foregroundStyle(.secondary)
            Button(action: use) {
                if busy { ProgressView().controlSize(.small).frame(maxWidth: .infinity) } else { Text("Use a time bonus (+\(bonuses.minutes) min)").frame(maxWidth: .infinity) }
            }
            .glassButton(prominent: true)
            .disabled(busy || !bonuses.canUseToday)
            if let reason = disabledReason {
                Text(reason).font(.caption).foregroundStyle(.secondary)
            }
            if let error = error {
                Text(error).font(.caption).foregroundStyle(.red)
            }
        }
    }

    private var disabledReason: String? {
        if bonuses.periodUsedUp {
            return bonuses.period == .week ? String(localized: "All time bonuses of this week are used.") : String(localized: "All time bonuses of this month are used.")
        }
        if !bonuses.canUseToday { return String(localized: "Daily limit reached. More bonuses tomorrow.") }
        return nil
    }

    private func use() {
        busy = true
        error = nil
        Task {
            do {
                try await model.sync.useBonus()
                model.overlay.hide()
            } catch {
                self.error = (error as? APIError)?.errorDescription ?? error.localizedDescription
            }
            busy = false
        }
    }
}

/// Asks the guardians for extra time and waits for their answer.
private struct TimeRequestSection: View {
    @EnvironmentObject private var model: AppModel
    @State private var selectedMinutes = 0
    @State private var status: String?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            CardHeader(title: "Need more time?", systemImage: "hand.wave")
            if status == "pending" {
                HStack(spacing: 10) {
                    ProgressView().controlSize(.small)
                    Text("Waiting for your guardians to answer.").font(.callout)
                }
            } else {
                if let text = statusText { Text(text).font(.callout) }
                Picker("Minutes", selection: $selectedMinutes) {
                    ForEach(presets, id: \.self) { Text(DurationFormatting.preset(minutes: $0)).tag($0) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                Button(action: request) {
                    if busy { ProgressView().controlSize(.small).frame(maxWidth: .infinity) } else { Text("Ask for more time").frame(maxWidth: .infinity) }
                }
                .glassButton()
                .disabled(busy || selectedMinutes == 0)
            }
            if let error = error {
                Text(error).font(.caption).foregroundStyle(.red)
            }
        }
        .onAppear { if selectedMinutes == 0 { selectedMinutes = presets.first ?? 0 } }
        .task(id: status) {
            // Loads the current request once, then polls while it is pending.
            if status == nil { await load() }
            while !Task.isCancelled, status == "pending" {
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                await load()
            }
        }
    }

    private var presets: [Int] {
        return model.state?.config.extraTimePresets ?? []
    }

    private var statusText: String? {
        switch status {
        case "approved": return String(localized: "Approved! Your extra time is on its way.")
        case "denied": return String(localized: "Your guardians denied the request.")
        case "expired": return String(localized: "The request expired without an answer.")
        default: return nil
        }
    }

    private func request() {
        busy = true
        error = nil
        Task {
            do {
                let request = try await model.api.requestTime(TimeRequestBody(minutes: selectedMinutes))
                status = request.status
            } catch {
                self.error = (error as? APIError)?.errorDescription ?? error.localizedDescription
            }
            busy = false
        }
    }

    private func load() async {
        do {
            let request = try await model.api.currentTimeRequest()
            if request?.status == "approved" { await model.sync.sync(reason: "extra time approved") }
            status = request?.status ?? "none"
        } catch {
            if status == nil { status = "none" }
        }
    }
}
