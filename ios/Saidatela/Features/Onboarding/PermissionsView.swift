import SwiftUI
import FamilyControls
import CoreLocation
import UserNotifications

/// Requests Screen Time (individual), notification and location permissions with a short explanation each.
struct PermissionsView: View {
    let onContinue: () -> Void

    @EnvironmentObject private var model: AppModel
    @State private var screenTimeApproved = false
    @State private var notificationsGranted: Bool?
    @State private var locationStatus: CLAuthorizationStatus = .notDetermined
    @State private var requesting = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("Saidatela needs a few permissions to protect this device.")
                    .font(.headline)

                PermissionRow(icon: "hourglass", title: "Screen Time", detail: "Required. Lets Saidatela limit apps and screen time on this device.", done: screenTimeApproved) {
                    await requestScreenTime()
                }
                PermissionRow(icon: "bell.badge", title: "Notifications", detail: "Warns when screen time is about to end and shows extra time.", done: notificationsGranted == true) {
                    notificationsGranted = await model.services.push.requestNotificationPermission()
                }
                PermissionRow(icon: "location", title: "Location", detail: "Lets guardians locate this device from the dashboard and detects the Wi-Fi network name.", done: locationStatus == .authorizedAlways || locationStatus == .authorizedWhenInUse) {
                    locationStatus = await model.services.location.requestPermissions()
                }

                if !screenTimeApproved {
                    Text("Screen Time permission is mandatory. Without it apps and time limits cannot be enforced.")
                        .font(.footnote)
                        .foregroundStyle(.orange)
                }

                Button {
                    Task {
                        requesting = true
                        await requestAll()
                        requesting = false
                    }
                } label: {
                    Text(requesting ? LocalizedStringKey("Requesting…") : LocalizedStringKey("Grant all"))
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(requesting)

                Button("Continue") { onContinue() }
                    .buttonStyle(.bordered)
                    .controlSize(.large)
                    .frame(maxWidth: .infinity)
                    .disabled(!screenTimeApproved)
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .navigationTitle("Permissions")
        .task { await refreshStatuses() }
    }

    // MARK: - Actions

    /// Requests every permission in sequence.
    private func requestAll() async {
        await requestScreenTime()
        notificationsGranted = await model.services.push.requestNotificationPermission()
        locationStatus = await model.services.location.requestPermissions()
    }

    /// Screen Time `.individual` authorization.
    private func requestScreenTime() async {
        screenTimeApproved = await model.services.screenTime.requestAuthorization()
        model.services.container.store.authorizationRevoked = !screenTimeApproved
    }

    /// Reads the current statuses.
    private func refreshStatuses() async {
        screenTimeApproved = model.services.screenTime.isApproved
        let status = await model.services.push.notificationStatus()
        notificationsGranted = status == .authorized || status == .provisional
        locationStatus = model.services.location.authorizationStatus
    }
}

/// One permission line with its request button.
struct PermissionRow: View {
    let icon: String
    let title: LocalizedStringKey
    let detail: LocalizedStringKey
    let done: Bool
    let action: () async -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon)
                .font(.title2)
                .frame(width: 32)
                .foregroundStyle(.tint)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.headline)
                Text(detail).font(.footnote).foregroundStyle(.secondary)
            }
            Spacer()
            if done {
                Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
            } else {
                Button("Allow") { Task { await action() } }
                    .buttonStyle(.bordered)
            }
        }
        .padding()
        .background(RoundedRectangle(cornerRadius: 12).fill(Color(.secondarySystemBackground)))
    }
}
