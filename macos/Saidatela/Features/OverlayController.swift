import AppKit
import SwiftUI

/// Borderless panel above every app and full screen space that can take keyboard input (guardian code).
private final class OverlayPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

/// Shows the blocked screen on every display. While the whole Mac is blocked it also hides the Dock and menu bar
/// and disables app switching, Force Quit and logging out from the menu.
@MainActor
final class OverlayController {
    private unowned let model: AppModel
    private var panels: [NSPanel] = []

    init(model: AppModel) {
        self.model = model
        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self = self, !self.panels.isEmpty else { return }
                self.closePanels()
                self.present()
            }
        }
    }

    func show(_ mode: OverlayMode) {
        // A device wide block wins over the explanation of a closed app.
        if case .app = mode, case .device = model.overlayMode { return }
        if model.overlayMode != mode { model.overlayMode = mode }
        present()
    }

    func hideDeviceBlock() {
        if case .device = model.overlayMode { hide() }
    }

    func hide() {
        guard model.overlayMode != nil || !panels.isEmpty else { return }
        closePanels()
        model.overlayMode = nil
        model.protection.lock()
        NSApp.presentationOptions = []
    }

    private func present() {
        if panels.isEmpty {
            for (index, screen) in NSScreen.screens.enumerated() {
                panels.append(makePanel(screen: screen, primary: index == 0))
            }
        }
        if !NSApp.isActive { NSApp.activate(ignoringOtherApps: true) }
        panels.first?.makeKeyAndOrderFront(nil)
        panels.dropFirst().forEach { $0.orderFrontRegardless() }
        if case .device = model.overlayMode {
            NSApp.presentationOptions = [.hideDock, .hideMenuBar, .disableProcessSwitching, .disableForceQuit, .disableSessionTermination, .disableHideApplication]
        } else {
            NSApp.presentationOptions = []
        }
    }

    private func makePanel(screen: NSScreen, primary: Bool) -> NSPanel {
        let panel = OverlayPanel(contentRect: screen.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        panel.level = .screenSaver
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        let blur = NSVisualEffectView(frame: NSRect(origin: .zero, size: screen.frame.size))
        blur.material = .fullScreenUI
        blur.blendingMode = .behindWindow
        blur.state = .active
        blur.autoresizingMask = [.width, .height]
        let content = NSHostingView(rootView: OverlayRoot(primary: primary).environmentObject(model))
        content.frame = blur.bounds
        content.autoresizingMask = [.width, .height]
        blur.addSubview(content)
        panel.contentView = blur
        panel.setFrame(screen.frame, display: true)
        return panel
    }

    private func closePanels() {
        panels.forEach { $0.orderOut(nil) }
        panels = []
    }
}

/// Root of one overlay panel: the blocked card on the main display, the backdrop only on the others.
private struct OverlayRoot: View {
    let primary: Bool
    @EnvironmentObject private var model: AppModel

    var body: some View {
        ZStack {
            AuroraBackground(tint: .orange).opacity(0.7)
            if primary, let mode = model.overlayMode {
                BlockedView(mode: mode)
                    .frame(maxWidth: 520)
                    .padding(40)
            }
        }
        .ignoresSafeArea()
    }
}
