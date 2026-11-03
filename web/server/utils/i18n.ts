// Server side translations: the language of the request being handled, localized HTTP errors and
// rendering of stored message keys (emails, notifications).
import type {H3Event} from "h3"
import {defaultLocale, isLocale, localeCookie, matchLocale, negotiateLocale, translate, type Locale, type MessageKey, type MessageParams, type Messages} from "~~/shared/i18n"
import de from "~~/shared/i18n/de"
import en from "~~/shared/i18n/en"
import ptBR from "~~/shared/i18n/pt-BR"

const dictionaries: Record<Locale, Messages> = {en, "pt-BR": ptBR, de}

// Language of a request: the website cookie, then Accept-Language (sent by the child apps), then English.
export function requestLocale(event: H3Event): Locale {
    return matchLocale(getCookie(event, localeCookie)) ?? negotiateLocale(getHeader(event, "accept-language")) ?? defaultLocale
}

// Returns the locale of the request in the current async context. Registered by the i18n Nitro
// plugin; outside a request (jobs, tests) everything is English.
let resolver: () => Locale | undefined = () => undefined

// Install the function that finds the current request locale.
export function setLocaleResolver(next: () => Locale | undefined): void {
    resolver = next
}

// Locale of the request being handled, English when there is none.
export function currentLocale(): Locale {
    return resolver() ?? defaultLocale
}

// A stored preference when valid, otherwise English (the recipient is not necessarily the one making the request).
export function preferredLocale(value: unknown): Locale {
    return isLocale(value) ? value : defaultLocale
}

// Translate a key, in the current request language unless `locale` is given.
export function tr(key: MessageKey, params?: MessageParams, locale: Locale = currentLocale()): string {
    return translate(dictionaries[locale], locale, key, params)
}

// HTTP error with an English `statusMessage` (reason phrases must be ASCII) and the localized text
// in `message`, which the dashboard and the child apps display.
export function localizedError(statusCode: number, key: MessageKey, params?: MessageParams) {
    return createError({statusCode, statusMessage: tr(key, params, defaultLocale), message: tr(key, params)})
}

// Translated text of a thrown error: the message of an HTTP error, otherwise the fallback text.
export function errorText(error: unknown, fallback: MessageKey): string {
    return error && typeof error === "object" && "statusMessage" in error && error instanceof Error && error.message ? error.message : tr(fallback)
}
