import AppKit
import SwiftUI

/// First run checklist a guardian completes right after pairing.
struct SetupView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Finish the setup").font(.largeTitle.bold())
                Text("Saidatela needs a few permissions to protect this Mac. A guardian with an administrator password should complete these steps.")
                    .foregroundStyle(.secondary)
            }
            PermissionsList()
                .glassCard()
            Spacer()
            HStack {
                Spacer()
                Button("Done") { model.completeSetup() }
                    .glassButton(prominent: true)
                    .keyboardShortcut(.defaultAction)
            }
        }
    }
}

/// Permission rows with their current status and the action that fixes them.
struct PermissionsList: View {
    @EnvironmentObject private var model: AppModel
    @State private var nextDnsHint = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            row("Notifications", detail: "Time warnings and extra time messages.", systemImage: "bell.badge", missing: "notifications") {
                Task {
                    _ = await model.notifier.requestAuthorization()
                    await model.refreshPermissions()
                }
            }
            row("Location", detail: "Lets guardians locate this Mac and see the Wi-Fi name.", systemImage: "location", missing: "location") {
                if model.location.isUndetermined {
                    model.location.requestAuthorization()
                } else {
                    open("x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices")
                }
            }
            row("Background guard", detail: "Reopens Saidatela if it is closed. Approve it in Login Items.", systemImage: "shield.lefthalf.filled", missing: "background_service") {
                model.backgroundGuard.register()
                model.backgroundGuard.openSettings()
            }
            if model.state?.config.nextDns?.isEffective == true {
                row("NextDNS filtering", detail: LocalizedStringKey(NextDnsService.enableInstructions), systemImage: "network.badge.shield.half.filled", missing: "next_dns") {
                    open("x-apple.systempreferences:com.apple.Network-Settings.extension")
                }
            }
            if model.isAdministrator {
                Label("This is an administrator account. Saidatela only restricts standard accounts: create a standard account for the child in System Settings > Users & Groups.", systemImage: "exclamationmark.triangle.fill")
                    .font(.callout)
                    .foregroundStyle(.orange)
            }
        }
        .task {
            while !Task.isCancelled {
                await model.refreshPermissions()
                try? await Task.sleep(nanoseconds: 2_000_000_000)
            }
        }
    }

    private func row(_ title: LocalizedStringKey, detail: LocalizedStringKey, systemImage: String, missing key: String, action: @escaping () -> Void) -> some View {
        let granted = !model.missingPermissions.contains(key)
        return HStack(spacing: 14) {
            Image(systemName: systemImage)
                .font(.title2)
                .frame(width: 32)
                .foregroundStyle(granted ? Color.saidatelaTeal : .orange)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline)
                Text(detail).font(.callout).foregroundStyle(.secondary)
            }
            Spacer()
            if granted {
                Image(systemName: "checkmark.circle.fill").font(.title2).foregroundStyle(Color.saidatelaTeal)
            } else {
                Button("Allow", action: action).glassButton()
            }
        }
    }

    private func open(_ link: String) {
        if let url = URL(string: link) { NSWorkspace.shared.open(url) }
    }
}
