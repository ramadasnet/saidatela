import SwiftUI
import CoreLocation
import UserNotifications
import UIKit

/// Read-only checklist of every permission and capability, with shortcuts to fix the missing ones.
struct PermissionsChecklistView: View {
    @EnvironmentObject private var model: AppModel
    @State private var notifications: UNAuthorizationStatus = .notDetermined
    @State private var dns: NextDnsService.Status = .disabled

    var body: some View {
        List {
            Section("Required") {
                ChecklistRow(title: "Screen Time (Family Controls)", ok: model.services.screenTime.isApproved, detail: model.services.screenTime.isApproved ? String(localized: "Approved") : String(localized: "Not approved: apps and limits are not enforced")) {
                    model.retryAuthorization()
                }
                ChecklistRow(title: "Counted apps selected", ok: model.services.container.selections.hasSelection(for: .counted), detail: String(localized: "Needed for usage thresholds")) {}
            }
            Section("Recommended") {
                ChecklistRow(title: "Notifications", ok: notifications == .authorized || notifications == .provisional, detail: describe(notifications)) {
                    Task { await model.services.push.requestNotificationPermission(); await refresh() }
                }
                ChecklistRow(title: "Location", ok: model.services.location.isAuthorized, detail: describe(model.services.location.authorizationStatus)) {
                    Task { _ = await model.services.location.requestPermissions() }
                }
                ChecklistRow(title: "Push notifications", ok: model.services.push.currentToken != nil, detail: model.services.push.isConfigured ? (model.services.push.currentToken != nil ? String(localized: "Registered") : String(localized: "Waiting for token")) : String(localized: "Firebase not configured")) {}
                if model.state?.config.nextDns?.isEffective == true {
                    ChecklistRow(title: "NextDNS profile", ok: { if case .active = dns { return true }; return false }(), detail: describe(dns)) {
                        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                    }
                }
            }
            Section {
                Text("The Screen Time passcode of this device must stay unknown to the child: with it, Screen Time restrictions can be changed or removed.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .navigationTitle("Permissions")
        .task { await refresh() }
    }

    // MARK: - Helpers

    private func refresh() async {
        notifications = await model.services.push.notificationStatus()
        dns = await model.services.nextDns.status()
    }

    private func describe(_ status: UNAuthorizationStatus) -> String {
        switch status {
        case .authorized, .provisional, .ephemeral: return String(localized: "Allowed")
        case .denied: return String(localized: "Denied in Settings")
        default: return String(localized: "Not requested")
        }
    }

    private func describe(_ status: CLAuthorizationStatus) -> String {
        switch status {
        case .authorizedAlways: return String(localized: "Always")
        case .authorizedWhenInUse: return String(localized: "While using the app")
        case .denied, .restricted: return String(localized: "Denied in Settings")
        default: return String(localized: "Not requested")
        }
    }

    private func describe(_ status: NextDnsService.Status) -> String {
        switch status {
        case .active: return String(localized: "Enabled")
        case .installedNotEnabled: return String(localized: "Installed, enable it in Settings")
        case .disabled: return String(localized: "Not installed")
        case .error(let message): return message
        }
    }
}

/// One checklist line.
struct ChecklistRow: View {
    let title: LocalizedStringKey
    let ok: Bool
    let detail: String
    let fix: () -> Void

    var body: some View {
        HStack {
            Image(systemName: ok ? "checkmark.circle.fill" : "exclamationmark.circle")
                .foregroundStyle(ok ? .green : .orange)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                Text(detail).font(.footnote).foregroundStyle(.secondary)
            }
            Spacer()
            if !ok {
                Button("Fix") { fix() }.glassButton(size: .regular)
            }
        }
    }
}
