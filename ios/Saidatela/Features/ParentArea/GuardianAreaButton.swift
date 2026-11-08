import SwiftUI

/// "Guardian area" entry button: accent tinted glass with accent text and icon, never a plain white or grey button.
struct GuardianAreaButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Label("Guardian area", systemImage: "lock.fill")
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(TonalGlassButtonStyle())
    }
}
