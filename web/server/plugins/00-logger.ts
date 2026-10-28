// Register startup, request-error, and shutdown logging hooks.
import {infisicalLoadedKeysEnv} from "../utils/infisical"
import logger from "../utils/logger"
import {getSettings} from "../utils/settings"

// Attach lifecycle logging to the Nitro application.
export default defineNitroPlugin((nitroApp) => {
    const settings = getSettings()
    logger.info("Saidatela.startup", `PID ${process.pid}`, `Environment ${process.env.NODE_ENV || "development"}`, `URL ${settings.app.url}`)
    const loadedKeysJson = process.env[infisicalLoadedKeysEnv]
    delete process.env[infisicalLoadedKeysEnv]
    if (loadedKeysJson) {
        try {
            const loadedKeys: unknown = JSON.parse(loadedKeysJson)
            if (Array.isArray(loadedKeys) && loadedKeys.every((key) => typeof key === "string")) {
                logger.info("Infisical", `Loaded keys: ${loadedKeys.join(", ") || "(none)"}`)
            } else {
                logger.warn("Infisical", "Invalid loaded-key startup metadata")
            }
        } catch {
            logger.warn("Infisical", "Invalid loaded-key startup metadata")
        }
    }
    if (!settings.security.sessionSecret) {
        logger.warn("Saidatela.startup", "security.sessionSecret is not configured, authentication and device pairing are unavailable")
    }

    nitroApp.hooks.hook("error", (error, context) => {
        const statusCode = "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500
        const request = context.event ? `${context.event.method} ${getRequestURL(context.event).pathname}` : "Non-request error"
        if (statusCode >= 500) {
            logger.error("Saidatela.request", request, `Status ${statusCode}`, error)
        } else {
            logger.warn("Saidatela.request", request, `Status ${statusCode}`, error.message)
        }
    })

    nitroApp.hooks.hook("close", () => logger.info("Saidatela.shutdown", `PID ${process.pid}`))
})
