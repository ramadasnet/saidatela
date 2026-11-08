import AppKit
import SaidatelaCore
import SwiftUI

/// Keeps the left-click popover and adds a native right-click menu.
@MainActor
final class MenuBarController: NSObject, NSMenuDelegate, NSMenuItemValidation {
    private let model: AppModel
    private let openWindow: OpenWindowAction
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let popover = NSPopover()
    private let menu = NSMenu()
    private let quitItem = NSMenuItem(title: String(localized: "Quit Saidatela"), action: #selector(quit), keyEquivalent: "")
    private var menuTimer: Timer?
    private let log = CoreLog(category: "MenuBar")

    init(model: AppModel, openWindow: OpenWindowAction) {
        self.model = model
        self.openWindow = openWindow
        super.init()

        let button = statusItem.button
        button?.image = NSImage(systemSymbolName: "hourglass", accessibilityDescription: "Saidatela")
        button?.target = self
        button?.action = #selector(click)
        button?.sendAction(on: [.leftMouseUp, .rightMouseUp])

        popover.behavior = .transient
        popover.contentViewController = NSHostingController(rootView: MenuBarView(onOpen: { [weak self] in self?.open() }).environmentObject(model))
        menu.delegate = self
        let openItem = NSMenuItem(title: String(localized: "Open Saidatela"), action: #selector(open), keyEquivalent: "")
        openItem.target = self
        menu.addItem(openItem)
        menu.addItem(.separator())
        quitItem.target = self
        menu.addItem(quitItem)
    }

    @objc private func click() {
        guard let button = statusItem.button else { return }
        if NSApp.currentEvent?.type == .rightMouseUp {
            popover.close()
            statusItem.menu = menu
            button.performClick(nil)
        } else if popover.isShown {
            popover.close()
        } else {
            popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
        }
    }

    @objc private func open() {
        popover.close()
        NSApp.activate(ignoringOtherApps: true)
        openWindow(id: "main")
    }

    @objc private func quit() {
        guard model.canQuit else {
            log.warning("Quit refused while protection is active")
            return
        }
        NSApp.terminate(nil)
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        return menuItem !== quitItem || model.canQuit
    }

    func menuWillOpen(_ menu: NSMenu) {
        quitItem.isEnabled = model.canQuit
        // Menu tracking suspends default-mode timers, so an expiring pause must be checked in common modes.
        let timer = Timer(timeInterval: 1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self = self else { return }
                self.quitItem.isEnabled = self.model.canQuit
            }
        }
        RunLoop.main.add(timer, forMode: .common)
        menuTimer = timer
    }

    func menuDidClose(_ menu: NSMenu) {
        statusItem.menu = nil
        menuTimer?.invalidate()
        menuTimer = nil
    }
}
