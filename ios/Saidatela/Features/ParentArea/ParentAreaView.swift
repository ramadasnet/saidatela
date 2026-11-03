import SwiftUI
import SaidatelaCore

/// Protected parent area: protection control, app selections, permissions, PIN, sync and NextDNS status.
struct ParentAreaView: View {
    @EnvironmentObject private var model: AppModel
    @State private var reactivating = false

    var body: some View {
        List {
            protectionSection
            Section("Apps on this device") {
                NavigationLink {
                    AppSelectionsView()
                } label: {
                    Label("App selections", systemImage: "square.grid.2x2")
                }
                Text("iOS app identities are chosen here, on the device. The dashboard controls the time limits, hours and schedules.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Section("Setup") {
                NavigationLink {
                    PermissionsChecklistView()
                } label: {
                    Label("Permissions checklist", systemImage: "checklist")
                }
                NavigationLink {
                    PinManagementView()
                } label: {
                    Label(model.pinConfigured ? LocalizedStringKey("Change or remove PIN") : LocalizedStringKey("Set an offline PIN"), systemImage: "key")
                }
                NavigationLink {
                    NextDnsStatusView()
                } label: {
                    Label("NextDNS", systemImage: "shield.lefthalf.filled")
                }
            }
            syncSection
        }
    }

    // MARK: - Sections

    /// Protection status and manual re-activation.
    private var protectionSection: some View {
        Section("Protection") {
            if let protection = model.decision?.protection, !protection.active {
                Label(protection.reactivateAt.map { String(localized: "Paused until \($0.formatted(date: .abbreviated, time: .shortened))") } ?? String(localized: "Paused until re-enabled"), systemImage: "lock.open")
                    .foregroundStyle(.orange)
                Button {
                    Task {
                        reactivating = true
                        await model.services.protection.reactivate(method: "manual")
                        model.refresh()
                        reactivating = false
                    }
                } label: {
                    HStack {
                        if reactivating { ProgressView() }
                        Text("Re-enable protection now")
                    }
                }
                .disabled(reactivating)
            } else {
                Label("Active", systemImage: "lock.shield.fill").foregroundStyle(.green)
                Text("Use the dashboard, the offline PIN or a one time code from the blocked screen to pause it.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            if model.state?.config.system.settingsBlocked == true {
                Label("Blocking the Settings app is not supported on iOS", systemImage: "info.circle")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
    }

    /// Sync facts and force sync.
    private var syncSection: some View {
        Section("Sync") {
            Button {
                model.forceSync()
            } label: {
                HStack {
                    Label("Sync now", systemImage: "arrow.triangle.2.circlepath")
                    Spacer()
                    if model.isSyncing { ProgressView() }
                }
            }
            .disabled(model.isSyncing)
            LabeledContent("Server", value: model.services.container.apiBaseURL.host ?? "-")
            LabeledContent("Last heartbeat", value: model.services.container.store.lastHeartbeatAt?.formatted(date: .abbreviated, time: .shortened) ?? String(localized: "never"))
            LabeledContent("Revision", value: model.state?.revision ?? "-")
            LabeledContent("Family timezone", value: model.state?.timezone ?? "-")
            LabeledContent("Used today (this device)", value: DurationFormatting.remaining(model.services.container.store.usageLedger?.usedSeconds ?? 0))
            if let error = model.lastSyncError {
                Text(error).font(.footnote).foregroundStyle(.red)
            }
        }
    }
}
