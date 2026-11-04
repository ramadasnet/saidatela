import SwiftUI
import SaidatelaCore

/// Full screen "Blocked" view shown while the device is blocked or after the child hit a shield over a blocked
/// app. Tapping the title 5 times within 2 seconds reveals the parent unlock form; when the shield's
/// "Guardian unlock" button requested it, the form is shown right away.
struct BlockedView: View {
    @EnvironmentObject private var model: AppModel
    @State private var detector = SecretTapDetector()
    @State private var showUnlock = false

    /// True when the block is caused by exhausted allowance (the only reason that offers extra-time requests).
    private var isTimeUp: Bool {
        if case .timeUp = reason { return true }
        return false
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                Spacer(minLength: 40)
                Image(systemName: "hand.raised.fill")
                    .font(.system(size: 72))
                    .foregroundStyle(.red)
                Text("Blocked")
                    .font(.system(size: 44, weight: .heavy))
                    .contentShape(Rectangle())
                    .onTapGesture { titleTapped() }
                    .accessibilityHint("Guardians: tap five times quickly to unlock")
                Text(reason.title)
                    .font(.title2.bold())
                Text(reason.message)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                details

                if isTimeUp {
                    TimeRequestSection()
                        .environmentObject(model)
                        .padding()
                        .background(RoundedRectangle(cornerRadius: 16).fill(Color(.secondarySystemBackground)))
                }

                if showUnlock {
                    UnlockView(onUnlocked: {
                        showUnlock = false
                        model.dismissBlocked()
                    })
                    .padding()
                    .background(RoundedRectangle(cornerRadius: 16).fill(Color(.secondarySystemBackground)))
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }

                if showsDismiss && !(model.decision?.plan.blocksEverything ?? false) {
                    Button("OK") { model.dismissBlocked() }
                        .buttonStyle(.bordered)
                        .controlSize(.large)
                }
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .background(Color(.systemBackground))
        .animation(.easeInOut, value: showUnlock)
        .onAppear {
            // The shield's "Guardian unlock" already revealed the parent flow: show the form directly.
            if model.services.container.store.parentUnlockRequested {
                showUnlock = true
            }
        }
    }

    // MARK: - Sections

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

    /// True when the screen was opened after a shield interaction and can be closed again.
    private var showsDismiss: Bool {
        return model.services.container.store.parentUnlockRequested || model.services.container.store.blockEncountered
    }

    /// Counts secret taps on the title.
    private func titleTapped() {
        if detector.register() {
            showUnlock = true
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
                                .buttonStyle(.bordered)
                                .tint(preset == selectedMinutes ? .accentColor : .secondary)
                        }
                    }
                    Button {
                        ask()
                    } label: {
                        if busy { ProgressView() } else { Text("Ask guardians for \(selectedMinutes) min").frame(maxWidth: .infinity) }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(busy)
                }
            } else {
                Text(statusMessage)
                    .font(.subheadline)
                    .multilineTextAlignment(.center)
                if status == "pending" {
                    Button("Check again") { refresh() }
                        .buttonStyle(.bordered)
                        .disabled(busy)
                }
                if status == "denied" || status == "expired" {
                    Button("Ask again") { ask() }
                        .buttonStyle(.bordered)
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
