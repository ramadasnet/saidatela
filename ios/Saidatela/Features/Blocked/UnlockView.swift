import SwiftUI
import SaidatelaCore

/// Guardian code form: the code from the guardian dashboard plus when protection resumes (10 min / 1 h / 24 h).
/// The code is verified offline. Used by the blocked screen and the guardian area gate.
struct UnlockView: View {
    /// Called once protection was paused successfully.
    let onUnlocked: () -> Void
    /// Shows a "Hide" action when set.
    var onHide: (() -> Void)?

    @EnvironmentObject private var model: AppModel
    @State private var code = ""
    @State private var minutes = ProtectionService.presets[0]
    @State private var working = false
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 12) {
                TextField("Guardian code", text: $code)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .font(.system(.title3, design: .monospaced))
                    .autocorrectionDisabled()
                    .padding()
                    .background(RoundedRectangle(cornerRadius: 12).fill(Color(.tertiarySystemFill)))
                    .onChange(of: code) { value in
                        let trimmed = String(value.filter { $0 != " " && $0 != "-" }.prefix(digits))
                        if trimmed != value { code = trimmed }
                    }
                Text("Open the guardian dashboard, select this device and tap \"Guardian code\". Codes change every minute.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Text("Protection resumes automatically after:")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Picker("Resume after", selection: $minutes) {
                    ForEach(ProtectionService.presets, id: \.self) { preset in
                        Text(DurationFormatting.preset(minutes: preset)).tag(preset)
                    }
                }
                .pickerStyle(.segmented)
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

            if let onHide = onHide {
                Button("Hide", action: onHide)
                    .frame(maxWidth: .infinity)
            }
        }
    }

    // MARK: - Submit

    /// Code length of the device's guardian code parameters.
    private var digits: Int {
        return model.state?.guardianCode?.digits ?? 8
    }

    private var canSubmit: Bool {
        return GuardianCode.normalize(code)?.count == digits
    }

    /// Verifies the code and pauses protection.
    private func submit() async {
        working = true
        error = nil
        defer { working = false }
        do {
            try await model.services.protection.pause(withCode: code, reactivateAfterMinutes: minutes)
            model.refresh()
            onUnlocked()
        } catch {
            self.error = error.localizedDescription
            code = ""
        }
    }
}
