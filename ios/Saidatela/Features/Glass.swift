import Combine
import SwiftUI

/// Liquid Glass helpers. iOS 26 renders real glass; iOS 16 to 18 fall back to translucent materials with the
/// same shapes, so every screen keeps one layout.
extension View {
    /// Floating glass surface for content groups.
    @ViewBuilder
    func glassCard(cornerRadius: CGFloat = 26, tint: Color? = nil, padding: CGFloat = 18) -> some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        if #available(iOS 26.0, *) {
            self.padding(padding).glassEffect(.regular.tint(tint?.opacity(0.25)), in: shape)
        } else {
            self.padding(padding)
                .background(.regularMaterial, in: shape)
                .background(tint?.opacity(0.12) ?? .clear, in: shape)
                .overlay(shape.strokeBorder(.white.opacity(0.18), lineWidth: 1))
                .shadow(color: .black.opacity(0.08), radius: 16, y: 6)
        }
    }

    /// Glass button style; `prominent` for the primary action of a screen.
    @ViewBuilder
    func glassButton(prominent: Bool = false, size: ControlSize = .large) -> some View {
        if #available(iOS 26.0, *) {
            if prominent {
                self.buttonStyle(.glassProminent).controlSize(size)
            } else {
                self.buttonStyle(.glass).controlSize(size)
            }
        } else {
            if prominent {
                self.buttonStyle(.borderedProminent).controlSize(size)
            } else {
                self.buttonStyle(.bordered).controlSize(size)
            }
        }
    }

    /// Recessed fill for text fields placed on glass (glass is never stacked on glass).
    func glassField(cornerRadius: CGFloat = 14) -> some View {
        self.padding()
            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
    }
}

/// Groups glass shapes so they blend and morph together (`GlassEffectContainer` on iOS 26).
struct GlassGroup<Content: View>: View {
    var spacing: CGFloat = 16
    @ViewBuilder var content: Content

    var body: some View {
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: spacing) { content }
        } else {
            content
        }
    }
}

/// Tonal glass button: accent tinted glass behind accent colored content, never a plain white or grey button.
/// In dark mode the content turns white over a stronger tint, as accent on accent tinted glass is too faint there.
struct TonalGlassButtonStyle: ButtonStyle {
    @Environment(\.colorScheme) private var colorScheme

    @ViewBuilder
    func makeBody(configuration: Configuration) -> some View {
        let dark = colorScheme == .dark
        let tint = Color.accentColor.opacity((dark ? 0.4 : 0.18) + (configuration.isPressed ? 0.12 : 0))
        let label = configuration.label
            .foregroundStyle(dark ? Color.white : Color.accentColor)
            .padding(.vertical, 14)
            .padding(.horizontal, 20)
        if #available(iOS 26.0, *) {
            label
                .glassEffect(.regular.tint(tint).interactive(), in: Capsule())
                .contentShape(Capsule())
        } else {
            let shape = RoundedRectangle(cornerRadius: 14, style: .continuous)
            label
                .background(.regularMaterial, in: shape)
                .background(tint, in: shape)
                .contentShape(shape)
        }
    }
}

/// Close / cancel toolbar button: the round glass "xmark" on iOS 26, a text button before.
struct DismissToolbarButton: View {
    let title: LocalizedStringKey
    let action: () -> Void

    var body: some View {
        if #available(iOS 26.0, *) {
            Button(role: .close, action: action)
        } else {
            Button(title, action: action)
        }
    }
}

/// Soft moving color field behind the glass, tinted by context (accent for normal use, warm when blocked).
/// Static when motion is reduced, power is limited or the screen is covered.
struct AuroraBackground: View {
    var tint: Color = .accentColor
    var isCovered = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var lowPowerMode = ProcessInfo.processInfo.isLowPowerModeEnabled

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 15, paused: reduceMotion || lowPowerMode || scenePhase != .active || isCovered)) { context in
            let phase = context.date.timeIntervalSinceReferenceDate / 12
            Canvas { canvas, size in
                let blobs: [(Color, Double)] = [(tint, 0), (.teal, 2.1), (.indigo, 4.2)]
                for (color, offset) in blobs {
                    let x = size.width * (0.5 + 0.35 * cos(phase + offset))
                    let y = size.height * (0.5 + 0.35 * sin(phase * 0.8 + offset))
                    let radius = max(size.width, size.height) * 0.45
                    canvas.fill(Path(ellipseIn: CGRect(x: x - radius, y: y - radius, width: radius * 2, height: radius * 2)), with: .color(color.opacity(0.3)))
                }
            }
            .blur(radius: 80)
        }
        .background(Color(.systemBackground))
        .ignoresSafeArea()
        .accessibilityHidden(true)
        .onAppear { lowPowerMode = ProcessInfo.processInfo.isLowPowerModeEnabled }
        .onReceive(NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange).receive(on: RunLoop.main)) { _ in
            lowPowerMode = ProcessInfo.processInfo.isLowPowerModeEnabled
        }
    }
}
