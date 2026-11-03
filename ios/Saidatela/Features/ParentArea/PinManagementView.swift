import SwiftUI

/// Change or remove the offline PIN from the parent area.
struct PinManagementView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var confirmRemove = false
    @State private var saved = false

    var body: some View {
        VStack(spacing: 0) {
            PinSetupView(onFinished: {
                saved = true
                Task { await model.services.sync.sync(reason: "pin-changed") }
                dismiss()
            }, allowSkip: false)

            if model.pinConfigured {
                Button(role: .destructive) {
                    confirmRemove = true
                } label: {
                    Text("Remove PIN")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
                .padding(24)
                .frame(maxWidth: 560)
                .confirmationDialog("Remove the offline PIN?", isPresented: $confirmRemove, titleVisibility: .visible) {
                    Button("Remove PIN", role: .destructive) {
                        model.services.pin.remove()
                        Task { await model.services.sync.sync(reason: "pin-removed") }
                        dismiss()
                    }
                } message: {
                    Text("Without a PIN, pausing the protection requires a one time code from the dashboard.")
                }
            }
        }
        .navigationTitle(model.pinConfigured ? LocalizedStringKey("Change PIN") : LocalizedStringKey("Set PIN"))
    }
}
