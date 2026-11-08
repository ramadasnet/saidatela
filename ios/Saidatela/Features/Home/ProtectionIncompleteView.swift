import SwiftUI

/// Persistent screen shown while the Screen Time authorization is missing or was revoked.
struct ProtectionIncompleteView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        VStack(spacing: 24) {
            Image(systemName: "exclamationmark.shield.fill")
                .font(.system(size: 72))
                .symbolRenderingMode(.hierarchical)
                .foregroundStyle(.orange)
            Text("Protection incomplete")
                .font(.largeTitle.bold())
                .multilineTextAlignment(.center)
            Text("Saidatela lost the Screen Time permission, so apps and time limits are not enforced right now. A guardian needs to grant it again.")
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            GlassGroup {
                VStack(spacing: 12) {
                    Button {
                        model.retryAuthorization()
                    } label: {
                        Text("Grant Screen Time permission").frame(maxWidth: .infinity)
                    }
                    .glassButton(prominent: true)
                    Button {
                        model.forceSync()
                    } label: {
                        Text("Check again").frame(maxWidth: .infinity)
                    }
                    .glassButton()
                }
            }
        }
        .glassCard(tint: .orange, padding: 28)
        .padding(20)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(AuroraBackground(tint: .orange))
    }
}
