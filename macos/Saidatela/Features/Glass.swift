import SwiftUI

/// Liquid Glass helpers. macOS 26 renders real glass; earlier systems fall back to translucent materials with the
/// same shapes, so every screen keeps one layout.
extension View {
    /// Floating glass surface for content groups.
    @ViewBuilder
    func glassCard(cornerRadius: CGFloat = 26, tint: Color? = nil, padding: CGFloat = 20) -> some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        if #available(macOS 26.0, *) {
            self.padding(padding).glassEffect(.regular.tint(tint?.opacity(0.25)), in: shape)
        } else {
            self.padding(padding)
                .background(.regularMaterial, in: shape)
                .background(tint?.opacity(0.12) ?? .clear, in: shape)
                .overlay(shape.strokeBorder(.white.opacity(0.18), lineWidth: 1))
                .shadow(color: .black.opacity(0.12), radius: 18, y: 8)
        }
    }

    /// Glass button style; `prominent` for the primary action of a screen.
    @ViewBuilder
    func glassButton(prominent: Bool = false) -> some View {
        if #available(macOS 26.0, *) {
            if prominent {
                self.buttonStyle(.glassProminent).controlSize(.large)
            } else {
                self.buttonStyle(.glass).controlSize(.large)
            }
        } else {
            if prominent {
                self.buttonStyle(.borderedProminent).controlSize(.large)
            } else {
                self.buttonStyle(.bordered).controlSize(.large)
            }
        }
    }
}

/// Groups glass shapes so they blend and morph together (`GlassEffectContainer` on macOS 26).
struct GlassGroup<Content: View>: View {
    var spacing: CGFloat = 16
    @ViewBuilder var content: Content

    var body: some View {
        if #available(macOS 26.0, *) {
            GlassEffectContainer(spacing: spacing) { content }
        } else {
            content
        }
    }
}

/// Brand colors shared with the dashboard.
extension Color {
    static let saidatelaTeal = Color(red: 0.07, green: 0.55, blue: 0.53)
    static let saidatelaSun = Color(red: 0.98, green: 0.68, blue: 0.22)
}

/// Soft moving color field behind the glass, tinted by context (teal for normal use, warm when blocked).
struct AuroraBackground: View {
    var tint: Color = .saidatelaTeal

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 15)) { context in
            let phase = context.date.timeIntervalSinceReferenceDate / 12
            Canvas { canvas, size in
                let blobs: [(Color, Double)] = [(tint, 0), (.saidatelaSun, 2.1), (.indigo, 4.2)]
                for (color, offset) in blobs {
                    let x = size.width * (0.5 + 0.35 * cos(phase + offset))
                    let y = size.height * (0.5 + 0.35 * sin(phase * 0.8 + offset))
                    let radius = max(size.width, size.height) * 0.45
                    canvas.fill(Path(ellipseIn: CGRect(x: x - radius, y: y - radius, width: radius * 2, height: radius * 2)), with: .color(color.opacity(0.35)))
                }
            }
            .blur(radius: 80)
        }
        .background(.background)
        .ignoresSafeArea()
    }
}

/// Icon plus title used at the top of glass cards.
struct CardHeader: View {
    let title: LocalizedStringKey
    let systemImage: String

    var body: some View {
        Label(title, systemImage: systemImage)
            .font(.headline)
            .foregroundStyle(.secondary)
    }
}
