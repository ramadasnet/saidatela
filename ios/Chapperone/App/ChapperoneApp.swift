import SwiftUI
import ChapperoneCore

/// Application entry point. Wires the delegate (push, background tasks), the shared model and the root view,
/// and forwards scene phase changes and pairing URLs to the model.
@main
struct ChapperoneApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var model = AppModel.shared

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .onOpenURL { url in
                    model.handle(url: url)
                }
                .onChange(of: scenePhase) { phase in
                    model.scenePhaseChanged(phase)
                }
        }
    }
}
