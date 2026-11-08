import SwiftUI

/// Main window: pairing, first setup or the child home.
struct RootView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        ZStack {
            AuroraBackground()
            Group {
                switch model.route {
                case .pairing: PairingView()
                case .setup: SetupView()
                case .home: HomeView()
                }
            }
            .padding(32)
            .transition(.opacity.combined(with: .scale(scale: 0.98)))
        }
        .animation(.smooth, value: model.route)
        .onOpenURL { model.handle(url: $0) }
    }
}
