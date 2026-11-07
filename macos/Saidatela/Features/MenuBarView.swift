import AppKit
import SaidatelaCore
import SwiftUI

/// Menu bar popover: a glance at the time left and a way back to the window.
struct MenuBarView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if model.isPaired {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Time left today").font(.caption).foregroundStyle(.secondary)
                    Text(DurationFormatting.remaining(model.decision?.remainingSeconds)).font(.system(size: 30, weight: .bold, design: .rounded))
                }
                if let window = model.decision?.rules.window {
                    Label(String(localized: "Allowed hours today: \(window.label)"), systemImage: "clock").font(.callout)
                }
                if model.decision?.protection.active == false {
                    Label("Paused", systemImage: "pause.circle").font(.callout).foregroundStyle(.orange)
                }
            } else {
                Text("This Mac is not paired yet.").font(.callout)
            }
            Button {
                NSApp.activate(ignoringOtherApps: true)
                openWindow(id: "main")
            } label: {
                Text("Open Saidatela").frame(maxWidth: .infinity)
            }
            .glassButton(prominent: true)
        }
        .padding(16)
        .frame(width: 260)
    }
}
