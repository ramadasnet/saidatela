import SwiftUI
import UIKit

/// Explains how to enable the NextDNS profile in Settings (iOS never enables DNS profiles automatically).
struct NextDnsSetupView: View {
    let onContinue: () -> Void

    @EnvironmentObject private var model: AppModel
    @State private var status: NextDnsService.Status = .disabled
    @State private var checking = false
    @State private var showMissingAlert = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Label("Safe browsing with NextDNS", systemImage: "shield.lefthalf.filled")
                    .font(.title2.bold())
                Text("Your guardians enabled NextDNS filtering. Saidatela installed a DNS profile, but iOS requires it to be turned on manually once:")
                Text(NextDnsService.enableInstructions)
                    .font(.callout)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .glassCard(cornerRadius: 22, padding: 16)
                statusLine
                Button("Open Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        UIApplication.shared.open(url)
                    }
                }
                .glassButton()
                .frame(maxWidth: .infinity)
                Button("Continue") {
                    Task {
                        checking = true
                        await refresh()
                        checking = false
                        if case .active(let code) = status, code == model.state?.config.nextDns?.code {
                            continueSetup()
                        } else {
                            showMissingAlert = true
                        }
                    }
                }
                .glassButton(prominent: true)
                .frame(maxWidth: .infinity)
                .disabled(checking)
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .background(AuroraBackground())
        .navigationTitle("NextDNS")
        .task { await refresh() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
            Task { await refresh() }
        }
        .alert("Missing permissions", isPresented: $showMissingAlert) {
            Button("Continue anyway") { continueSetup() }
            Button("Open NextDNS") { UIApplication.shared.open(NextDnsService.affiliateURL) }
            Button("Review permissions", role: .cancel) { }
        } message: {
            Text("The DNS profile is not enabled, so the configured NextDNS filtering will not work.")
        }
    }

    private func continueSetup() {
        Task { await model.services.sync.sync(reason: "nextdns-setup") }
        onContinue()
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
