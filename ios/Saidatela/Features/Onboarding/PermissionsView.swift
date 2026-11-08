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
    @State private var checking = true
    @State private var showMissingAlert = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("Saidatela needs a few permissions to protect this device.")
                    .font(.headline)

                GlassGroup {
                    VStack(spacing: 12) {
                        PermissionRow(icon: "hourglass", title: "Screen Time", detail: "Required. Lets Saidatela limit apps and screen time on this device.", done: screenTimeApproved) {
                            await requestScreenTime()
                        }
                        PermissionRow(icon: "bell.badge", title: "Notifications", detail: "Warns when screen time is about to end and shows extra time.", done: notificationsGranted == true) {
                            notificationsGranted = await model.services.push.requestNotificationPermission()
                        }
                        PermissionRow(icon: "location", title: "Location", detail: "Lets guardians locate this device from the dashboard and detects the Wi-Fi network name.", done: locationStatus == .authorizedAlways || locationStatus == .authorizedWhenInUse) {
                            locationStatus = await model.services.location.requestPermissions()
                        }
                    }
                }

                if !screenTimeApproved {
                    Text("Screen Time permission is mandatory. Without it apps and time limits cannot be enforced.")
                        .font(.footnote)
                        .foregroundStyle(.orange)
                }

                Button {
                    guard !requesting else { return }
                    requesting = true
                    Task {
                        await requestAll()
                        requesting = false
                    }
                } label: {
                    Text(requesting ? LocalizedStringKey("Requesting…") : LocalizedStringKey("Grant all"))
                        .frame(maxWidth: .infinity)
                }
                .glassButton(prominent: true)
                .disabled(requesting || checking)

                Button("Continue") {
                    guard !checking else { return }
                    checking = true
                    Task {
                        await refreshStatuses()
                        checking = false
                        guard screenTimeApproved else { return }
                        if missingMessage.isEmpty {
                            continueSetup()
                        } else {
                            showMissingAlert = true
                        }
                    }
                }
                .glassButton()
                .frame(maxWidth: .infinity)
                .disabled(requesting || checking || !screenTimeApproved)
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .background(AuroraBackground())
        .navigationTitle("Permissions")
        .task { await refreshStatuses() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
            Task { await refreshStatuses() }
        }
        .alert("Missing permissions", isPresented: $showMissingAlert) {
            Button("Continue anyway") { continueSetup() }
            Button("Review permissions", role: .cancel) { }
        } message: {
            Text(missingMessage)
        }
    }

    private var missingMessage: String {
        var lines: [String] = []
        if notificationsGranted != true {
            lines.append(String(localized: "Notifications are off: no warnings about remaining time, extra time or protection problems."))
        }
        switch locationStatus {
        case .authorizedAlways:
            break
        case .authorizedWhenInUse:
            lines.append(String(localized: "Location is set to \"While Using\": locating this device in the background may be unavailable."))
        default:
            lines.append(String(localized: "Location is off: guardians cannot locate this device or see the Wi-Fi name."))
        }
        return lines.joined(separator: "\n")
    }

    private func continueSetup() {
        screenTimeApproved = model.services.screenTime.isApproved
        guard screenTimeApproved else {
            showMissingAlert = false
            return
        }
        Task { await model.services.sync.sync(reason: "permissions") }
        onContinue()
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
        notificationsGranted = status == .authorized || status == .provisional || status == .ephemeral
        locationStatus = model.services.location.authorizationStatus
        checking = false
    }
}

/// One permission line on glass with its request button.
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
                    .glassButton(size: .regular)
            }
        }
        .glassCard(cornerRadius: 22, padding: 16)
    }
}
