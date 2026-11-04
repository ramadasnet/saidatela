import SwiftUI
import SaidatelaCore

/// Gate in front of the parent area: the offline PIN when one is configured, otherwise the online code flow
/// (which pauses protection per the contract). When protection is already paused the area opens directly.
struct ParentGateView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var unlocked = false
    @State private var pin = ""
    @State private var error: String?
    @State private var checking = false

    var body: some View {
        NavigationStack {
            Group {
                if unlocked || protectionPaused {
                    ParentAreaView()
                } else if model.pinConfigured {
                    pinGate
                } else {
                    codeGate
                }
            }
            .navigationTitle(unlocked || protectionPaused ? LocalizedStringKey("Guardian area") : LocalizedStringKey("Guardians only"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
            }
        }
    }

    // MARK: - Gates

    /// Local PIN check (does not pause protection).
    private var pinGate: some View {
        VStack(spacing: 16) {
            Image(systemName: "lock.fill").font(.system(size: 48)).foregroundStyle(.tint)
            Text("Enter the guardian PIN").font(.headline)
            SecureField("PIN", text: $pin)
                .keyboardType(.numberPad)
                .multilineTextAlignment(.center)
                .padding()
                .background(RoundedRectangle(cornerRadius: 12).fill(Color(.secondarySystemBackground)))
                .onSubmit { Task { await checkPin() } }
            if let error = error {
                Text(error).font(.footnote).foregroundStyle(.red)
            }
            Button("Unlock") { Task { await checkPin() } }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(checking || !model.services.pin.isValid(pin))
        }
        .padding(24)
        .frame(maxWidth: 480)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    /// Online code flow: pauses protection with the chosen re-activation preset, then opens the area.
    private var codeGate: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("No offline PIN is configured on this device. Enter a one time code from the guardian dashboard; this pauses the protection while you make changes.")
                    .foregroundStyle(.secondary)
                UnlockView(onUnlocked: { unlocked = true }, initialMode: .code)
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
    }

    // MARK: - Helpers

    private var protectionPaused: Bool {
        return model.decision?.protection.active == false
    }

    /// Verifies the PIN locally. Hashing runs off the main actor, so this waits without freezing the form.
    private func checkPin() async {
        guard !checking else { return }
        checking = true
        defer { checking = false }
        if await model.services.pin.verify(pin) {
            unlocked = true
            error = nil
        } else {
            error = String(localized: "Wrong PIN.")
            pin = ""
        }
    }
}
