import SwiftUI
import SaidatelaCore

/// Parent unlock form: offline PIN (mandatory 10 min / 1 h re-activation) or online code
/// (optional 10 min / 1 h / 24 h / none). Used by the blocked screen and the parent area gate.
struct UnlockView: View {
    /// Called once protection was paused successfully.
    let onUnlocked: () -> Void

    @EnvironmentObject private var model: AppModel
    @State private var mode: Mode
    @State private var pin = ""
    @State private var code = ""
    @State private var pinMinutes = 10
    @State private var codeMinutes: Int? = 60
    @State private var working = false
    @State private var error: String?

    /// Which credential is being entered.
    enum Mode: Hashable {
        case pin
        case code
    }

    init(onUnlocked: @escaping () -> Void, initialMode: Mode? = nil) {
        self.onUnlocked = onUnlocked
        _mode = State(initialValue: initialMode ?? (AppModel.shared.pinConfigured ? .pin : .code))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            if model.pinConfigured {
                Picker("Method", selection: $mode) {
                    Text("Offline PIN").tag(Mode.pin)
                    Text("Online code").tag(Mode.code)
                }
                .pickerStyle(.segmented)
            }

            switch mode {
            case .pin:
                pinForm
            case .code:
                codeForm
            }

            if let error = error {
                Text(error).font(.footnote).foregroundStyle(.red)
            }

            Button {
                Task { await submit() }
            } label: {
                HStack {
                    if working { ProgressView() }
                    Text("Pause protection")
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .disabled(working || !canSubmit)
        }
    }

    // MARK: - Forms

    /// Offline PIN with the mandatory re-activation delay.
    private var pinForm: some View {
        VStack(alignment: .leading, spacing: 12) {
            SecureField("Guardian PIN", text: $pin)
                .keyboardType(.numberPad)
                .padding()
                .background(RoundedRectangle(cornerRadius: 12).fill(Color(.secondarySystemBackground)))
            Text("Protection resumes automatically after:")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Picker("Resume after", selection: $pinMinutes) {
                ForEach(ProtectionService.pinPresets, id: \.self) { minutes in
                    Text(DurationFormatting.preset(minutes: minutes)).tag(minutes)
                }
            }
            .pickerStyle(.segmented)
            Text("Guardians receive a notification on their dashboard when the PIN is used.")
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }

    /// Online one time code with an optional re-activation delay.
    private var codeForm: some View {
        VStack(alignment: .leading, spacing: 12) {
            TextField("Deactivation code", text: $code)
                .font(.system(.body, design: .monospaced))
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .padding()
                .background(RoundedRectangle(cornerRadius: 12).fill(Color(.secondarySystemBackground)))
            Text("Generate the code in the guardian dashboard. Protection resumes after:")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Picker("Resume after", selection: $codeMinutes) {
                ForEach(ProtectionService.codePresets, id: \.self) { minutes in
                    Text(DurationFormatting.preset(minutes: minutes)).tag(Optional(minutes))
                }
                Text("Manually").tag(Optional<Int>.none)
            }
            .pickerStyle(.segmented)
        }
    }

    // MARK: - Submit

    private var canSubmit: Bool {
        switch mode {
        case .pin: return model.services.pin.isValid(pin)
        case .code: return PairingPayload.isValid(code: PairingPayload.normalize(code: code))
        }
    }

    /// Runs the selected deactivation flow.
    private func submit() async {
        working = true
        error = nil
        defer { working = false }
        do {
            switch mode {
            case .pin:
                try await model.services.protection.pause(withPin: pin, verify: { await model.services.pin.verify($0) }, reactivateAfterMinutes: pinMinutes)
            case .code:
                try await model.services.protection.deactivate(withCode: code, reactivateAfterMinutes: codeMinutes)
            }
            model.refresh()
            onUnlocked()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
