import SwiftUI
import SaidatelaCore

/// Child facing main screen: name, protection status, remaining time, allowed hours and the locked guardian area.
struct HomeView: View {
    @EnvironmentObject private var model: AppModel
    @State private var showParentGate = false

    var body: some View {
        NavigationStack {
            ScrollView {
                GlassGroup {
                    VStack(spacing: 16) {
                        greeting
                        StatusCard(title: "Protection", value: protectionLabel, icon: protectionActive ? "lock.shield.fill" : "lock.open", tint: protectionActive ? .green : .orange, tintsBackground: true)
                        StatusCard(title: "Time left today", value: DurationFormatting.remaining(model.decision?.remainingSeconds), icon: "hourglass", tint: remainingTint, detail: bonusesLabel)
                        StatusCard(title: "Allowed hours today", value: windowLabel, icon: "clock", tint: .blue)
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
                }
                .padding(20)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
            .background(AuroraBackground(isCovered: showParentGate))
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

    /// Locked entry to the guardian area.
    private var parentAreaButton: some View {
        GuardianAreaButton { showParentGate = true }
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

    /// "Time bonuses: 3 of 5 left this month", nil when the child has no bonuses.
    private var bonusesLabel: String? {
        guard let bonuses = model.state?.bonuses else { return nil }
        if bonuses.period == .week {
            return String(localized: "Time bonuses: \(bonuses.remaining) of \(bonuses.count) left this week")
        }
        return String(localized: "Time bonuses: \(bonuses.remaining) of \(bonuses.count) left this month")
    }

    private var remainingTint: Color {
        guard let remaining = model.decision?.remainingSeconds else { return .green }
        if remaining <= 0 { return .red }
        if remaining < NotificationPlanner.fifteenMinutes { return .orange }
        return .green
    }
}

/// Glass card with an icon, a title, a value and an optional secondary line. With `tintsBackground` the status
/// color tints the glass.
struct StatusCard: View {
    let title: LocalizedStringKey
    let value: String
    let icon: String
    let tint: Color
    var tintsBackground = false
    var detail: String?

    var body: some View {
        HStack(spacing: 16) {
            Image(systemName: icon)
                .font(.title)
                .symbolRenderingMode(.hierarchical)
                .foregroundStyle(tint)
                .frame(width: 44)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.subheadline).foregroundStyle(.secondary)
                Text(value).font(.title2.bold())
                if let detail = detail {
                    Text(detail).font(.caption).foregroundStyle(.secondary)
                }
            }
            Spacer()
        }
        .glassCard(tint: tintsBackground ? tint : nil)
    }
}
