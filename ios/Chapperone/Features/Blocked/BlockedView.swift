import SwiftUI
import ChapperoneCore

/// Full screen "Blocked" view shown while the device is blocked or after the parent tapped "Parent unlock"
/// on a system shield. Tapping the title 5 times within 2 seconds reveals the parent unlock form.
struct BlockedView: View {
    @EnvironmentObject private var model: AppModel
    @State private var detector = SecretTapDetector()
    @State private var showUnlock = false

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
                    .accessibilityHint("Parents: tap five times quickly to unlock")
                Text(reason.title)
                    .font(.title2.bold())
                Text(reason.message)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                details

                if showUnlock {
                    UnlockView(onUnlocked: {
                        showUnlock = false
                        model.dismissBlocked()
                    })
                    .padding()
                    .background(RoundedRectangle(cornerRadius: 16).fill(Color(.secondarySystemBackground)))
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }

                if model.services.container.store.parentUnlockRequested && !(model.decision?.plan.blocksEverything ?? false) {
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

    /// Counts secret taps on the title.
    private func titleTapped() {
        if detector.register() {
            showUnlock = true
        }
    }
}
