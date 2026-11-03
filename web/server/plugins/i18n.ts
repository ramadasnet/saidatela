// Make the request language available to server code that has no event at hand (errors, emails).
import {requestLocale, setLocaleResolver, tr} from "../utils/i18n"

export default defineNitroPlugin((nitroApp) => {
    setLocaleResolver(() => {
        const event = tryUseEvent()
        if (!event) {
            return undefined
        }
        event.context.locale ??= requestLocale(event)
        return event.context.locale
    })

    // Request validation errors carry the raw validator output in `message`; clients show `message`,
    // so replace it with a translated text. The details stay in `data`. Error hooks run before the
    // error response is rendered.
    nitroApp.hooks.hook("error", (error, {event}) => {
        const httpError = error as Error & {statusCode?: number; statusMessage?: string}
        if (event && httpError.statusCode === 400 && httpError.statusMessage === "Validation Error") {
            httpError.message = tr("server.errors.invalidRequest", undefined, requestLocale(event))
        }
    })
})

// The event of the current request, or undefined outside a request (scheduled work, startup).
function tryUseEvent() {
    try {
        return useEvent()
    } catch {
        return undefined
    }
}
