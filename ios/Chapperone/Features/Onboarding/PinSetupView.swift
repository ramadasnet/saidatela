import SwiftUI
import ChapperoneCore

/// Optional offline parent PIN (4 to 8 digits). Reused by the parent area to change the PIN.
struct PinSetupView: View {
    /// Called after the PIN was saved or the step was skipped.
    let onFinished: () -> Void
    /// Hides the skip button when changing an existing PIN.
    var allowSkip: Bool = true

    @EnvironmentObject private var model: AppModel
    @State private var pin = ""
    @State private var confirmation = ""
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("Parents can set an offline PIN to pause the protection temporarily when the device has no internet. This step is optional: without a PIN, a one time code from the dashboard is required.")
                    .foregroundStyle(.secondary)

                SecureField("PIN (4-8 digits)", text: $pin)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .padding()
                    .background(RoundedRectangle(cornerRadius: 12).fill(Color(.secondarySystemBackground)))
                SecureField("Repeat PIN", text: $confirmation)
                    .keyboardType(.numberPad)
                    .padding()
                    .background(RoundedRectangle(cornerRadius: 12).fill(Color(.secondarySystemBackground)))

                if let error = error {
                    Text(error).font(.footnote).foregroundStyle(.red)
                }

                Button("Save PIN") { save() }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .frame(maxWidth: .infinity)
                    .disabled(!model.services.pin.isValid(pin) || pin != confirmation)

                if allowSkip {
                    Button("Skip for now") { onFinished() }
                        .buttonStyle(.bordered)
                        .controlSize(.large)
                        .frame(maxWidth: .infinity)
                }
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .navigationTitle("Offline PIN")
    }

    /// Validates and stores the PIN.
    private func save() {
        guard model.services.pin.isValid(pin) else {
            error = "The PIN must have 4 to 8 digits."
            return
        }
        guard pin == confirmation else {
            error = "The PINs do not match."
            return
        }
        model.services.pin.set(pin)
        onFinished()
    }
}
