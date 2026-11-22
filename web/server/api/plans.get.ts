// Public plan data (limits, live Creem prices, billing availability and signup promo) for the
// pricing page and checkout labels. Resolved per request because secrets (Infisical) and live
// Creem prices only exist on the server at runtime.
import {isBillingConfigured} from "../utils/settings"
import {publicPlans, signupPromo} from "../domain/family/entitlement"

export default defineEventHandler(() => ({
    plans: publicPlans(),
    billingConfigured: isBillingConfigured(),
    promo: signupPromo()
}))
