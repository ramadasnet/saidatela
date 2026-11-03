import SwiftUI
import UIKit
import SaidatelaCore

/// NextDNS status in the parent area: configuration from the dashboard, profile state and how to enable it.
struct NextDnsStatusView: View {
    @EnvironmentObject private var model: AppModel
    @State private var status: NextDnsService.Status = .disabled

    var body: some View {
        List {
            Section("Configuration") {
                let config = model.state?.config.nextDns
                LabeledContent("Enabled in dashboard", value: config?.isEffective == true ? String(localized: "Yes") : String(localized: "No"))
                if let url = config?.dohURL {
                    LabeledContent("DoH endpoint", value: url.absoluteString)
                        .font(.footnote)
                }
            }
            Section("Device profile") {
                switch status {
                case .active(let code):
                    Label("Active (code \(code))", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
                case .installedNotEnabled(let code):
                    Label("Installed (code \(code)) but not enabled", systemImage: "exclamationmark.circle").foregroundStyle(.orange)
                    Text(NextDnsService.enableInstructions).font(.footnote)
                    Button("Open Settings") {
                        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                    }
                case .disabled:
                    Label("No profile installed", systemImage: "circle").foregroundStyle(.secondary)
                case .error(let message):
                    Label(message, systemImage: "xmark.octagon").foregroundStyle(.red)
                }
                Button("Re-apply configuration") {
                    Task {
                        await model.services.nextDns.apply(model.state?.config.nextDns)
                        status = await model.services.nextDns.status()
                    }
                }
            }
            Section {
                Text("The DNS profile requires the Network Extension (dns-settings) capability granted by Apple. Only DNS queries are filtered; the profile is not a VPN.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .navigationTitle("NextDNS")
        .task { status = await model.services.nextDns.status() }
    }
}
