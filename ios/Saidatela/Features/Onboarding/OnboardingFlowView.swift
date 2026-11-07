import SwiftUI
import SaidatelaCore

/// Steps shown right after pairing: permissions and NextDNS instructions (when enabled).
struct OnboardingFlowView: View {
    /// Onboarding steps in order.
    enum Step: Hashable {
        case permissions
        case nextDns
    }

    @EnvironmentObject private var model: AppModel
    @State private var step: Step = .permissions

    var body: some View {
        NavigationStack {
            Group {
                switch step {
                case .permissions:
                    PermissionsView(onContinue: advanceFromPermissions)
                case .nextDns:
                    NextDnsSetupView(onContinue: { model.completeOnboarding() })
                }
            }
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    /// Finishes right away when the NextDNS integration is not enabled for this child.
    private func advanceFromPermissions() {
        if model.state?.config.nextDns?.isEffective == true {
            step = .nextDns
        } else {
            model.completeOnboarding()
        }
    }
}
