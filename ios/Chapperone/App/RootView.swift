import SwiftUI

/// Switches between the top level screens according to the model route.
struct RootView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        Group {
            switch model.route {
            case .pairing:
                PairingView()
            case .onboarding:
                OnboardingFlowView()
            case .home:
                HomeView()
            case .blocked:
                BlockedView()
            case .protectionIncomplete:
                ProtectionIncompleteView()
            }
        }
        .animation(.default, value: model.route)
    }
}
