// Load the live plan prices from the Creem products once at startup.
import {refreshPlanPrices} from "../domain/billing/creem"

export default defineNitroPlugin(async () => {
    await refreshPlanPrices()
})
