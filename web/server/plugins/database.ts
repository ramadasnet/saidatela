// Apply the D1 schema at startup, purge expired rows on a schedule, and close the local database on shutdown.
import {closeDatabase, ensureSchema, isDatabaseConfigured, isProductionEnvironment, purgeExpired} from "../data/sql"
import logger from "../utils/logger"
import {getSettings} from "../utils/settings"

export default defineNitroPlugin(async (nitroApp) => {
    let timer: ReturnType<typeof setInterval> | undefined
    if (isDatabaseConfigured() || isProductionEnvironment()) {
        logger.info("Database.init", "Ensuring D1 schema")
        try {
            await ensureSchema()
            try {
                await purgeExpired()
            } catch (error) {
                logger.error("Database.purge", error, "Failed to purge expired rows")
            }
            const intervalMs = getSettings().database.purgeIntervalMinutes * 60 * 1000
            timer = setInterval(() => {
                purgeExpired().catch((error: unknown) => logger.error("Database.purge", error, "Failed to purge expired rows"))
            }, intervalMs)
            timer.unref()
            logger.info("Database.init", "D1 schema ready")
        } catch (error) {
            logger.error("Database.init", error, "Failed to initialize D1")
            if (isProductionEnvironment()) {
                throw error
            }
        }
    } else {
        logger.warn("Database.init", "database is not configured, database-backed routes are unavailable")
    }
    nitroApp.hooks.hook("close", async () => {
        if (timer) {
            clearInterval(timer)
        }
        await closeDatabase()
    })
})
