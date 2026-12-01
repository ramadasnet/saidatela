// Load the live plan prices from the Paddle products at startup, in the background so a slow or
// unreachable Paddle never delays the server start. Until loaded, the settings prices apply.
import {refreshPlanPrices} from "../domain/billing/paddle"
import logger from "../utils/logger"

export default defineNitroPlugin(() => {
    refreshPlanPrices().catch((error: unknown) => logger.warn("Billing.prices", "Could not refresh the plan prices", error))
})
