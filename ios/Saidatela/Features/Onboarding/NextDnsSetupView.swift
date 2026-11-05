import SwiftUI
import UIKit

/// Explains how to enable the NextDNS profile in Settings (iOS never enables DNS profiles automatically).
struct NextDnsSetupView: View {
    let onContinue: () -> Void

    @EnvironmentObject private var model: AppModel
    @State private var status: NextDnsService.Status = .disabled

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Label("Safe browsing with NextDNS", systemImage: "shield.lefthalf.filled")
                    .font(.title2.bold())
                Text("Your guardians enabled NextDNS filtering. Saidatela installed a DNS profile, but iOS requires it to be turned on manually once:")
                Text(NextDnsService.enableInstructions)
                    .font(.callout)
                    .padding()
                    .background(RoundedRectangle(cornerRadius: 12).fill(Color(.secondarySystemBackground)))
                statusLine
                Button("Open Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        UIApplication.shared.open(url)
                    }
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
                .frame(maxWidth: .infinity)
                Button("Continue") { onContinue() }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .frame(maxWidth: .infinity)
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .navigationTitle("NextDNS")
        .task { await refresh() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
            Task { await refresh() }
        }
    }

    /// Current profile status.
    private var statusLine: some View {
        HStack {
            switch status {
            case .active:
                Label("DNS profile is active", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
            case .installedNotEnabled:
                Label("Profile installed, not enabled yet", systemImage: "exclamationmark.circle").foregroundStyle(.orange)
            case .disabled:
                Label("Profile not installed yet", systemImage: "circle").foregroundStyle(.secondary)
            case .error(let message):
                Label(message, systemImage: "xmark.octagon").foregroundStyle(.red)
            }
        }
        .font(.footnote)
    }

    /// Installs the profile if needed and reads its status.
    private func refresh() async {
        await model.services.nextDns.apply(model.state?.config.nextDns)
        status = await model.services.nextDns.status()
    }
}
