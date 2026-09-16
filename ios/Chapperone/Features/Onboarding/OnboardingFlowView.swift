import SwiftUI
import ChapperoneCore

/// Steps shown right after pairing: permissions, NextDNS instructions (when enabled) and the optional PIN.
struct OnboardingFlowView: View {
    /// Onboarding steps in order.
    enum Step: Hashable {
        case permissions
        case nextDns
        case pin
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
                    NextDnsSetupView(onContinue: { step = .pin })
                case .pin:
                    PinSetupView(onFinished: { model.completeOnboarding() })
                }
            }
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    /// Skips the NextDNS step when the integration is not enabled for this child.
    private func advanceFromPermissions() {
        if model.state?.config.nextDns?.isEffective == true {
            step = .nextDns
        } else {
            step = .pin
        }
    }
}
