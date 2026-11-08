import SwiftUI
import SaidatelaCore

/// Gate in front of the guardian area: a guardian code pauses protection with the chosen re-activation preset,
/// then the area opens. When protection is already paused the area opens directly.
struct ParentGateView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var unlocked = false

    var body: some View {
        NavigationStack {
            Group {
                if unlocked || protectionPaused {
                    ParentAreaView()
                } else {
                    codeGate
                }
            }
            .navigationTitle(unlocked || protectionPaused ? LocalizedStringKey("Guardian area") : LocalizedStringKey("Guardians only"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    DismissToolbarButton(title: "Close") { dismiss() }
                }
            }
        }
    }

    // MARK: - Gate

    /// Guardian code form: pauses protection, then opens the area.
    private var codeGate: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Enter a guardian code to pause the protection while you make changes.")
                    .foregroundStyle(.secondary)
                UnlockView(onUnlocked: { unlocked = true })
                    .glassCard()
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .background(AuroraBackground())
    }

    // MARK: - Helpers

    private var protectionPaused: Bool {
        return model.decision?.protection.active == false
    }
}
