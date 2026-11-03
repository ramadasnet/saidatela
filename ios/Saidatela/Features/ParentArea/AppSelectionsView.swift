import SwiftUI
import FamilyControls
import SaidatelaCore

/// Lets the parent pick, with `FamilyActivityPicker`, the apps for the `block` and `allow_always` policies,
/// the apps that count toward screen time, and the apps of every `allow_only` schedule from the state.
struct AppSelectionsView: View {
    @EnvironmentObject private var model: AppModel
    @State private var editing: SelectionKey?
    @State private var selection = FamilyActivitySelection()

    var body: some View {
        List {
            Section {
                row(.blocked, title: String(localized: "Blocked apps"), detail: String(localized: "Never allowed to open."), icon: "nosign")
                row(.allowAlways, title: String(localized: "Always allowed apps"), detail: String(localized: "Usable even when the screen time is used up (allowed hours still apply)."), icon: "checkmark.seal")
                row(.counted, title: String(localized: "Apps that count as screen time"), detail: String(localized: "Select all categories to count everything. Needed for the time limit to be enforced."), icon: "hourglass")
            } header: {
                Text("Policies")
            } footer: {
                Text("App identities never leave this device. Time limits, hours and schedules are configured in the dashboard.")
            }

            let schedules = (model.state?.config.schedules ?? []).filter { $0.action == .allowOnly }
            if !schedules.isEmpty {
                Section("Allow-only schedules") {
                    ForEach(schedules) { schedule in
                        row(.schedule(id: schedule.id), title: schedule.name.isEmpty ? String(localized: "Schedule") : schedule.name, detail: "\(schedule.days.map { $0.label }.joined(separator: ", ")) · \(schedule.window.label)", icon: "calendar")
                    }
                }
            }
        }
        .navigationTitle("App selections")
        .familyActivityPicker(isPresented: Binding(get: { editing != nil }, set: { if !$0 { finishEditing() } }), selection: $selection)
    }

    // MARK: - Rows

    /// One selection row with its count.
    private func row(_ key: SelectionKey, title: String, detail: String, icon: String) -> some View {
        Button {
            selection = model.services.container.selections.selection(for: key)
            editing = key
        } label: {
            HStack {
                Label {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).foregroundStyle(.primary)
                        Text(detail).font(.footnote).foregroundStyle(.secondary)
                    }
                } icon: {
                    Image(systemName: icon)
                }
                Spacer()
                Text("\(model.services.container.selections.count(for: key))")
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
        }
    }

    // MARK: - Save

    /// Persists the picked selection and re-applies enforcement and monitoring.
    private func finishEditing() {
        guard let key = editing else { return }
        model.services.container.selections.save(selection, for: key)
        editing = nil
        if let decision = model.services.enforcer.enforce() {
            model.services.scheduler.update(with: decision, force: true)
        }
        model.refresh()
    }
}
