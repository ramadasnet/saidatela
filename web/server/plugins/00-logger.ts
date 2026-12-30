// Register startup, request-error, and shutdown logging hooks.
import logger from "../utils/logger"
import {getSettings} from "../utils/settings"

// Attach lifecycle logging to the Nitro application.
export default defineNitroPlugin((nitroApp) => {
    const settings = getSettings()
    // Infisical secrets were already loaded on import; drop the client secret in production (dev reloads modules in-process).
    if (process.env.NODE_ENV === "production") {
        delete process.env.SDT_infisical_clientSecret
        delete process.env.SDT_INFISICAL_CLIENT_SECRET
    }
    logger.info("Saidatela.startup", `PID ${process.pid}`, `Environment ${process.env.NODE_ENV || "development"}`, `URL ${settings.app.url}`)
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
