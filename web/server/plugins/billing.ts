// Load the live plan prices from the Stripe products at startup, in the background so a slow or
// unreachable Stripe never delays the server start. Until loaded, the settings prices apply.
import {refreshPlanPrices} from "../domain/billing/stripe"
import logger from "../utils/logger"

export default defineNitroPlugin(() => {
    refreshPlanPrices().catch((error: unknown) => logger.warn("Billing.prices", "Could not refresh the plan prices", error))
})
