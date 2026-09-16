// Initialize MongoDB indexes at startup and close the client on shutdown.
import {ensureIndexes} from "../data/collections"
import {closeDatabase} from "../utils/database"
import logger from "../utils/logger"
import {getSettings} from "../utils/settings"

// Skip database initialization when the deployment intentionally has no URI.
export default defineNitroPlugin(async (nitroApp) => {
    if (getSettings().database.uri) {
        logger.info("Database.init", "Ensuring MongoDB indexes")
        try {
            await ensureIndexes()
            logger.info("Database.init", "MongoDB indexes ready")
        } catch (error) {
            logger.error("Database.init", error, "Failed to initialize MongoDB")
        }
    } else {
        logger.warn("Database.init", "database.uri is not configured, database-backed routes are unavailable")
    }
    nitroApp.hooks.hook("close", closeDatabase)
})
