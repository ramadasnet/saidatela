// Register startup, request-error, and shutdown logging hooks.
import logger from "../utils/logger"
import {getSettings} from "../utils/settings"

// Attach lifecycle logging to the Nitro application.
export default defineNitroPlugin((nitroApp) => {
    const settings = getSettings()
    logger.info("Chapperone.startup", `PID ${process.pid}`, `Environment ${process.env.NODE_ENV || "development"}`, `URL ${settings.app.url}`)
    if (!settings.security.sessionSecret) {
        logger.warn("Chapperone.startup", "security.sessionSecret is not configured, authentication and device pairing are unavailable")
    }

    nitroApp.hooks.hook("error", (error, context) => {
        const statusCode = "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500
        const request = context.event ? `${context.event.method} ${getRequestURL(context.event).pathname}` : "Non-request error"
        if (statusCode >= 500) {
            logger.error("Chapperone.request", request, `Status ${statusCode}`, error)
        } else {
            logger.warn("Chapperone.request", request, `Status ${statusCode}`, error.message)
        }
    })

    nitroApp.hooks.hook("close", () => logger.info("Chapperone.shutdown", `PID ${process.pid}`))
})
