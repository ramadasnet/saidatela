// Public plan data (limits, live Paddle prices, billing availability and signup promo) for the
// pricing page and checkout labels. Resolved per request because secrets (Infisical) and live
// Paddle prices only exist on the server at runtime.
import {getSettings, isBillingConfigured} from "../utils/settings"
import {publicPlans, signupPromo} from "../domain/family/entitlement"

export default defineEventHandler(() => {
    const {clientToken, environment} = getSettings().paddle
    return {
        plans: publicPlans(),
        billingConfigured: isBillingConfigured(),
        // Public Paddle.js configuration of the checkout page.
        paddle: {clientToken, environment},
        promo: signupPromo()
    }
})
