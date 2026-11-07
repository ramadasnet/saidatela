import SaidatelaCore
import SwiftUI

/// Child home: time left, allowed hours, protection and bonuses on glass cards.
struct HomeView: View {
    @EnvironmentObject private var model: AppModel
    @State private var showGuardian = false

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack {
                Text(greeting).font(.largeTitle.bold())
                Spacer()
                if model.isSyncing { ProgressView().controlSize(.small) }
            }
            TimeLeftCard()
            GlassGroup {
                HStack(spacing: 16) {
                    InfoCard(title: "Allowed hours today", systemImage: "clock", value: model.decision?.rules.window?.label ?? String(localized: "Any time"))
                    InfoCard(title: "Protection", systemImage: "shield.lefthalf.filled", value: protectionText, tint: (model.decision?.protection.active ?? true) ? nil : .orange)
                }
            }
            if let schedule = model.decision?.activeSchedule {
                InfoCard(title: "Active schedule", systemImage: "calendar", value: schedule.name.isEmpty ? String(localized: "Schedule") : schedule.name)
            }
            if let bonuses = model.state?.bonuses {
                InfoCard(title: "Time bonuses", systemImage: "gift", value: BonusText.summary(bonuses))
            }
            if let error = model.lastError {
                Label(String(localized: "Offline: \(error)"), systemImage: "wifi.slash").font(.callout).foregroundStyle(.secondary)
            }
            Spacer()
            HStack {
                Spacer()
                Button { showGuardian = true } label: { Label("Guardian area", systemImage: "lock.shield") }
                    .glassButton()
            }
        }
        .sheet(isPresented: $showGuardian) {
            GuardianView { showGuardian = false }
                .frame(width: 480)
                .padding(24)
        }
    }

    private var greeting: String {
        guard let name = model.state?.device.childName, !name.isEmpty else { return String(localized: "Hi there!") }
        return String(localized: "Hi \(name)!")
    }

    private var protectionText: String {
        guard let protection = model.decision?.protection, !protection.active else { return String(localized: "Active") }
        guard let until = protection.reactivateAt else { return String(localized: "Paused") }
        return String(localized: "Paused until \(until.formatted(date: .omitted, time: .shortened))")
    }
}

/// Large remaining time with a progress ring.
private struct TimeLeftCard: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        HStack(spacing: 24) {
            ZStack {
                Circle().stroke(.quaternary, lineWidth: 14)
                Circle()
                    .trim(from: 0, to: progress)
                    .stroke(Color.saidatelaTeal.gradient, style: StrokeStyle(lineWidth: 14, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(.smooth, value: progress)
                Image(systemName: "hourglass").font(.title).foregroundStyle(.secondary)
            }
            .frame(width: 110, height: 110)
            VStack(alignment: .leading, spacing: 6) {
                CardHeader(title: "Time left today", systemImage: "timer")
                Text(DurationFormatting.remaining(model.decision?.remainingSeconds))
                    .font(.system(size: 44, weight: .bold, design: .rounded))
                    .contentTransition(.numericText())
            }
            Spacer()
        }
        .glassCard(tint: .saidatelaTeal)
    }

    private var progress: Double {
        guard let decision = model.decision, let remaining = decision.remainingSeconds, let total = decision.rules.totalAllowanceSeconds, total > 0 else { return 1 }
        return min(max(Double(remaining) / Double(total), 0), 1)
    }
}

/// Small titled value on glass.
struct InfoCard: View {
    let title: LocalizedStringKey
    let systemImage: String
    let value: String
    var tint: Color?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            CardHeader(title: title, systemImage: systemImage)
            Text(value).font(.title3.weight(.semibold))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassCard(cornerRadius: 22, tint: tint, padding: 16)
    }
}

/// Time bonus texts shared by the home and the blocked screen.
enum BonusText {
    static func summary(_ bonuses: BonusStatus) -> String {
        if bonuses.period == .week {
            return String(localized: "\(bonuses.remaining) of \(bonuses.count) left this week · \(bonuses.availableToday) more today")
        }
        return String(localized: "\(bonuses.remaining) of \(bonuses.count) left this month · \(bonuses.availableToday) more today")
    }
}
