import SwiftUI

/// Persistent screen shown while the Screen Time authorization is missing or was revoked.
struct ProtectionIncompleteView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        VStack(spacing: 24) {
            Image(systemName: "exclamationmark.shield.fill")
                .font(.system(size: 72))
                .foregroundStyle(.orange)
            Text("Protection incomplete")
                .font(.largeTitle.bold())
            Text("Saidatela lost the Screen Time permission, so apps and time limits are not enforced right now. A guardian needs to grant it again.")
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            Button("Grant Screen Time permission") {
                model.retryAuthorization()
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            Button("Check again") {
                model.forceSync()
            }
            .buttonStyle(.bordered)
        }
        .padding(32)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(.systemBackground))
    }
}
