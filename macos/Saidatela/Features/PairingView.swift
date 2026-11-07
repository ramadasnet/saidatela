import SaidatelaCore
import SwiftUI

/// Pairing with the code shown in the guardian dashboard (or a `saidatela://pair` link).
struct PairingView: View {
    @EnvironmentObject private var model: AppModel
    @State private var code = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        VStack(spacing: 24) {
            Spacer()
            Image(systemName: "hourglass.circle.fill")
                .font(.system(size: 72))
                .foregroundStyle(Color.saidatelaTeal.gradient)
            VStack(spacing: 8) {
                Text("Welcome to Saidatela").font(.largeTitle.bold())
                Text("A guardian adds this Mac in the Saidatela dashboard and types the pairing code shown there.")
                    .multilineTextAlignment(.center)
                    .foregroundStyle(.secondary)
            }
            VStack(spacing: 16) {
                TextField("Pairing code", text: $code)
                    .textFieldStyle(.plain)
                    .font(.system(size: 28, weight: .semibold, design: .monospaced))
                    .multilineTextAlignment(.center)
                    .padding(.vertical, 12)
                    .onSubmit(pair)
                    .onChange(of: code) { _, value in
                        let normalized = PairingPayload.normalize(code: value)
                        if normalized != value { code = normalized }
                    }
                if let error = error ?? model.lastError {
                    Text(error).font(.callout).foregroundStyle(.red).multilineTextAlignment(.center)
                }
                Button(action: pair) {
                    if busy { ProgressView().controlSize(.small).frame(maxWidth: .infinity) } else { Text("Pair this Mac").frame(maxWidth: .infinity) }
                }
                .glassButton(prominent: true)
                .disabled(busy || !PairingPayload.isValid(code: code))
                .keyboardShortcut(.defaultAction)
            }
            .glassCard()
            .frame(maxWidth: 380)
            Spacer()
        }
    }

    private func pair() {
        guard PairingPayload.isValid(code: code), !busy else { return }
        busy = true
        error = nil
        Task {
            do {
                try await model.sync.pair(PairingPayload(code: code))
            } catch {
                self.error = (error as? APIError)?.errorDescription ?? error.localizedDescription
            }
            busy = false
        }
    }
}
