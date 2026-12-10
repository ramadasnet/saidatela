// Prepare the database (web schema plus the admin tables), purge expired admin rows on a schedule and load the live
// plan prices. Production refuses to start without Google sign-in and an allow list.
import {closeDatabase} from "../../../web/server/data/sql"
import {refreshPlanPrices} from "../../../web/server/domain/billing/stripe"
import logger from "../../../web/server/utils/logger"
import {getSettings} from "../../../web/server/utils/settings"
import {isAdminLoginConfigured} from "../utils/auth"
import {adminUrl} from "../utils/config"
import {ensureAdminSchema, purgeAdminRows} from "../utils/store"

export default defineNitroPlugin(async (nitroApp) => {
    const production = (process.env.APP_ENV || process.env.NODE_ENV) === "production"
    if (!isAdminLoginConfigured()) {
        const message = "Configure admin.allowedEmails and a Google client (admin.google or auth.google) to sign in"
        if (production) {
            throw new Error(message)
        }
        logger.warn("Admin.startup", message)
    }
    if (production && !getSettings().admin.url.startsWith("https:")) {
        throw new Error("admin.url must be configured with an HTTPS origin in production")
    }
    await ensureAdminSchema()
    const purge = () => purgeAdminRows().catch((error: unknown) => logger.error("Admin.purge", error))
    await purge()
    const timer = setInterval(purge, getSettings().database.purgeIntervalMinutes * 60 * 1000)
    timer.unref()
    refreshPlanPrices().catch((error: unknown) => logger.warn("Billing.prices", "Could not refresh the plan prices", error))
    logger.info("Admin.startup", `Admin site ${adminUrl()}`, `${getSettings().admin.allowedEmails.length} allow-listed admins`)
    nitroApp.hooks.hook("close", async () => {
        clearInterval(timer)
        await closeDatabase()
    })
})
