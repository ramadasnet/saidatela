import SaidatelaCore
import SwiftUI

/// Guardian area behind the current guardian code: pause or resume the protection, permissions and sync.
struct GuardianView: View {
    var onClose: () -> Void
    @EnvironmentObject private var model: AppModel
    @State private var code = ""
    @State private var unlocked = false
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Label("Guardian area", systemImage: "lock.shield").font(.title2.bold())
                Spacer()
                Button {
                    model.protection.lock()
                    onClose()
                } label: {
                    Image(systemName: "xmark")
                }
                .glassButton()
                .keyboardShortcut(.cancelAction)
            }
            if unlocked && model.protection.isGuardianUnlocked {
                area
            } else {
                gate
            }
            if let error = error {
                Text(error).font(.callout).foregroundStyle(.red)
            }
        }
        .onAppear { unlocked = model.protection.isGuardianUnlocked }
    }

    private var gate: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Enter the guardian code shown in the Saidatela dashboard. It works offline and changes every minute.")
                .foregroundStyle(.secondary)
            HStack {
                SecureField("Guardian code", text: $code)
                    .textFieldStyle(.roundedBorder)
                    .font(.title3.monospacedDigit())
                    .onSubmit(unlock)
                Button("Unlock", action: unlock)
                    .glassButton(prominent: true)
                    .disabled(code.isEmpty)
            }
        }
    }

    private var area: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 10) {
                CardHeader(title: "Protection", systemImage: "shield.lefthalf.filled")
                if model.decision?.protection.active ?? true {
                    Text("Pause the protection. It turns back on by itself.").font(.callout).foregroundStyle(.secondary)
                    HStack {
                        ForEach(ProtectionService.presets, id: \.self) { minutes in
                            Button(DurationFormatting.preset(minutes: minutes)) { pause(minutes) }
                                .glassButton()
                                .disabled(busy)
                        }
                    }
                } else {
                    if let until = model.decision?.protection.reactivateAt {
                        Text(String(localized: "Paused until \(until.formatted(date: .abbreviated, time: .shortened))")).font(.callout)
                    }
                    Button("Turn protection back on") {
                        Task {
                            await model.protection.reactivate()
                            onClose()
                        }
                    }
                    .glassButton(prominent: true)
                }
            }
            Divider()
            PermissionsList()
            Divider()
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    if let state = model.state {
                        Text(verbatim: "\(state.device.childName) · \(state.device.name)").font(.callout)
                    }
                    if let last = model.store.lastHeartbeatAt {
                        Text(String(localized: "Last sync: \(last.formatted(date: .omitted, time: .shortened))")).font(.caption).foregroundStyle(.secondary)
                    }
                    Text(String(localized: "Version \(AppSettings.appVersion)")).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Button("Sync now") { Task { await model.sync.sync(reason: "guardian") } }
                    .glassButton()
                    .disabled(model.isSyncing)
            }
        }
    }

    private func unlock() {
        do {
            try model.protection.unlock(withCode: code)
            unlocked = true
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
        code = ""
    }

    private func pause(_ minutes: Int) {
        busy = true
        Task {
            do {
                try await model.protection.pause(reactivateAfterMinutes: minutes)
                model.overlay.hide()
                onClose()
            } catch {
                self.error = error.localizedDescription
                unlocked = model.protection.isGuardianUnlocked
            }
            busy = false
        }
    }
}
