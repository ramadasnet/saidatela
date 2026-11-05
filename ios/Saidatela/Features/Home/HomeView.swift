import SwiftUI
import SaidatelaCore

/// Child facing main screen: name, remaining time, allowed hours, protection status and the locked parent area.
struct HomeView: View {
    @EnvironmentObject private var model: AppModel
    @State private var showParentGate = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    greeting
                    StatusCard(title: "Time left today", value: DurationFormatting.remaining(model.decision?.remainingSeconds), icon: "hourglass", tint: remainingTint)
                    StatusCard(title: "Allowed hours today", value: windowLabel, icon: "clock", tint: .blue)
                    StatusCard(title: "Protection", value: protectionLabel, icon: protectionActive ? "lock.shield.fill" : "lock.open", tint: protectionActive ? .green : .orange)
                    if let schedule = model.decision?.activeSchedule {
                        StatusCard(title: "Active schedule", value: schedule.name.isEmpty ? String(localized: "Schedule") : schedule.name, icon: "calendar", tint: .purple)
                    }
                    if let error = model.lastSyncError {
                        Text("Offline: \(error)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    parentAreaButton
                }
                .padding(20)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
            .navigationTitle("Saidatela")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    if model.isSyncing { ProgressView() }
                }
            }
            .sheet(isPresented: $showParentGate) {
                ParentGateView()
                    .environmentObject(model)
            }
            .refreshable {
                await model.services.sync.sync(reason: "pull-to-refresh")
                model.refresh()
            }
        }
    }

    // MARK: - Sections

    /// Child name.
    private var greeting: some View {
        VStack(spacing: 4) {
            Group {
                if let childName = model.state?.device.childName {
                    Text("Hi \(childName)!")
                } else {
                    Text("Hi there!")
                }
            }
            .font(.largeTitle.bold())
            Text(model.state?.device.name ?? "")
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
        .padding(.vertical, 12)
    }

    /// Locked entry to the parent area.
    private var parentAreaButton: some View {
        Button {
            showParentGate = true
        } label: {
            Label("Guardian area", systemImage: "lock.fill")
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(.bordered)
        .controlSize(.large)
        .padding(.top, 12)
    }

    // MARK: - Derived

    private var protectionActive: Bool {
        return model.decision?.protection.active ?? true
    }

    private var protectionLabel: String {
        guard let protection = model.decision?.protection, !protection.active else { return String(localized: "Active") }
        if let at = protection.reactivateAt {
            return String(localized: "Paused until \(at.formatted(date: .omitted, time: .shortened))")
        }
        return String(localized: "Paused")
    }

    private var windowLabel: String {
        guard let window = model.decision?.rules.window else { return String(localized: "Any time") }
        return window.label
    }

    private var remainingTint: Color {
        guard let remaining = model.decision?.remainingSeconds else { return .green }
        if remaining <= 0 { return .red }
        if remaining < NotificationPlanner.fifteenMinutes { return .orange }
        return .green
    }
}

/// Card with an icon, a title and a value.
struct StatusCard: View {
    let title: LocalizedStringKey
    let value: String
    let icon: String
    let tint: Color

    var body: some View {
        HStack(spacing: 16) {
            Image(systemName: icon)
                .font(.title)
                .foregroundStyle(tint)
                .frame(width: 44)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.subheadline).foregroundStyle(.secondary)
                Text(value).font(.title2.bold())
            }
            Spacer()
        }
        .padding()
        .background(RoundedRectangle(cornerRadius: 16).fill(Color(.secondarySystemBackground)))
    }
}
