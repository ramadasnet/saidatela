// Apply the D1 schema at startup and close the local database on shutdown.
import {closeDatabase, ensureSchema, isDatabaseConfigured, purgeExpired} from "../data/sql"
import logger from "../utils/logger"

export default defineNitroPlugin(async (nitroApp) => {
    if (isDatabaseConfigured()) {
        logger.info("Database.init", "Ensuring D1 schema")
        try {
            await ensureSchema()
            await purgeExpired()
            logger.info("Database.init", "D1 schema ready")
        } catch (error) {
            logger.error("Database.init", error, "Failed to initialize D1")
        }
    } else {
        logger.warn("Database.init", "database is not configured, database-backed routes are unavailable")
    }
    nitroApp.hooks.hook("close", closeDatabase)
})
