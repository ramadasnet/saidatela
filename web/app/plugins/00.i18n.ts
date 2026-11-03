// Resolve the visitor language and expose translation helpers as `$t` and `$i18n` (see useI18n).
// Order: `?lang=` query, the language cookie, Accept-Language (navigator languages in the browser), English.
import {defaultLocale, localeCookie, matchLocale, messageLoaders, negotiateLocale, translate, type Locale, type MessageKey, type MessageParams} from "~~/shared/i18n"
import {formatDuration} from "~~/shared/time"

export default defineNuxtPlugin(async () => {
    const cookie = useCookie<string | null>(localeCookie, {maxAge: 60 * 60 * 24 * 365, sameSite: "lax", path: "/"})
    const route = useRoute()
    const router = useRouter()
    const header = useRequestHeaders(["accept-language"])["accept-language"]
    const queryLocale = matchLocale(langParam(useRequestURL()))
    const locale = useState<Locale>("locale", () => queryLocale ?? matchLocale(cookie.value) ?? negotiateLocale(import.meta.client ? navigator.languages : header) ?? defaultLocale)
    if (queryLocale && cookie.value !== queryLocale) {
        cookie.value = queryLocale
    }
    const messages = shallowRef(await messageLoaders[locale.value]())

    // Translate a key in the active language.
    const t = (key: MessageKey, params?: MessageParams): string => translate(messages.value, locale.value, key, params)

    // Switch language, remember it in the cookie and, for signed-in parents, in their account so emails follow.
    async function setLocale(next: Locale): Promise<void> {
        messages.value = await messageLoaders[next]()
        locale.value = next
        cookie.value = next
        // A `?lang=` in the address would win over the new cookie on the next load.
        if (route.query.lang) {
            const {lang: _lang, ...query} = route.query
            await router.replace({query})
        }
        if (useAuthStore().user) {
            await $fetch("/api/account", {method: "PATCH", body: {locale: next}}).catch(() => undefined)
        }
    }

    // Relative time such as "3 min ago".
    function timeAgo(value: string | Date | undefined | null): string {
        if (!value) {
            return t("common.time.never")
        }
        const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000)
        if (seconds < 45) {
            return t("common.time.justNow")
        }
        const minutes = Math.round(seconds / 60)
        if (minutes < 60) {
            return t("common.time.minutesAgo", {count: minutes})
        }
        const hours = Math.round(minutes / 60)
        if (hours < 24) {
            return t("common.time.hoursAgo", {count: hours})
        }
        const days = Math.round(hours / 24)
        return days === 1 ? t("common.time.yesterday") : t("common.time.daysAgo", {count: days})
    }

    // Date and time in the active language, for example "3 Nov 2026, 21:38".
    function dateTime(value: string | Date | undefined | null, options: Intl.DateTimeFormatOptions = {dateStyle: "medium", timeStyle: "short"}): string {
        return value ? new Date(value).toLocaleString(locale.value, options) : ""
    }

    // Minutes as "2h 30m", or "Unlimited" when there is no limit.
    function limit(minutes: number | null | undefined): string {
        return minutes === null || minutes === undefined ? t("common.time.unlimited") : formatDuration(minutes * 60)
    }

    // Whole euro amount in the active language, for example "39 €" or "€39".
    function price(eur: number): string {
        return new Intl.NumberFormat(locale.value, {style: "currency", currency: "EUR", maximumFractionDigits: eur % 1 ? 2 : 0}).format(eur)
    }

    return {provide: {t, i18n: {locale: readonly(locale), t, setLocale, timeAgo, dateTime, limit, price}}}
})

// The `lang` query parameter. Server rendered error pages come from an internal request whose `url`
// parameter holds the original address, so its query is read too.
function langParam(url: URL): string | null {
    const original = url.searchParams.get("url")
    return url.searchParams.get("lang") ?? (original ? new URL(original, url.origin).searchParams.get("lang") : null)
}
