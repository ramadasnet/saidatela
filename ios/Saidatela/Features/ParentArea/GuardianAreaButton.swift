import SwiftUI

/// "Guardian area" entry button: tonal accent fill with accent text and icon, never a plain white or grey button.
struct GuardianAreaButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Label("Guardian area", systemImage: "lock.fill")
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(TonalButtonStyle())
    }
}

/// Filled tonal style: accent color at low opacity behind accent colored content.
struct TonalButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(Color.accentColor)
            .padding(.vertical, 14)
            .padding(.horizontal, 20)
            .background(RoundedRectangle(cornerRadius: 12).fill(Color.accentColor.opacity(configuration.isPressed ? 0.24 : 0.14)))
            .contentShape(RoundedRectangle(cornerRadius: 12))
    }
}
