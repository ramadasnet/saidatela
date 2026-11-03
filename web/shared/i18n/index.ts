// Translations shared by the server and the browser. English is the source dictionary; every other
// locale must have the same shape, which the typecheck enforces.
import type {Messages} from "./en"

export const locales = ["en", "pt-BR", "de"] as const
export type Locale = (typeof locales)[number]
export const defaultLocale: Locale = "en"

// Cookie holding the language picked on the website, read by SSR and the API.
export const localeCookie = "sdt_locale"

// Native names for the language switcher.
export const localeNames: Record<Locale, string> = {en: "English", "pt-BR": "Português (Brasil)", de: "Deutsch"}

// A leaf with plural forms, selected with Intl.PluralRules and the `count` parameter.
export type PluralMessage = {zero?: string; one?: string; two?: string; few?: string; many?: string; other: string}
export type MessageParams = Record<string, string | number>

// Dotted paths of every leaf in the dictionary, for example "common.nav.pricing".
type Paths<T> = {[K in keyof T & string]: T[K] extends string | PluralMessage ? K : `${K}.${Paths<T[K]>}`}[keyof T & string]
export type MessageKey = Paths<Messages>
export type {Messages}

// Lazy loaders, so the browser only downloads the active language.
export const messageLoaders: Record<Locale, () => Promise<Messages>> = {
    en: () => import("./en").then((m) => m.default),
    "pt-BR": () => import("./pt-BR").then((m) => m.default),
    de: () => import("./de").then((m) => m.default)
}

// Whether a value is one of the supported locales.
export function isLocale(value: unknown): value is Locale {
    return typeof value === "string" && (locales as readonly string[]).includes(value)
}

// Map a language tag (cookie, query, Accept-Language entry) to a supported locale: "pt", "pt-PT" and
// "pt-BR" give "pt-BR", "de-AT" gives "de". Returns null when unsupported.
export function matchLocale(tag: string | null | undefined): Locale | null {
    if (!tag) {
        return null
    }
    const lower = tag.trim().toLowerCase().replace("_", "-")
    const exact = locales.find((locale) => locale.toLowerCase() === lower)
    if (exact) {
        return exact
    }
    const language = lower.split("-")[0]
    return locales.find((locale) => locale.toLowerCase().split("-")[0] === language) ?? null
}

// Best supported locale for an Accept-Language header (or a list of tags), honoring q weights.
export function negotiateLocale(header: string | readonly string[] | null | undefined): Locale | null {
    if (!header) {
        return null
    }
    const entries = (typeof header === "string" ? header.split(",") : [...header])
        .map((entry, index) => {
            const [tag, ...params] = entry.trim().split(";")
            const q = params.map((param) => param.trim()).find((param) => param.startsWith("q="))
            return {tag: tag!.trim(), q: q ? Number(q.slice(2)) || 0 : 1, index}
        })
        .filter((entry) => entry.tag && entry.tag !== "*" && entry.q > 0)
        .sort((a, b) => b.q - a.q || a.index - b.index)
    for (const entry of entries) {
        const locale = matchLocale(entry.tag)
        if (locale) {
            return locale
        }
    }
    return null
}

// Read a dotted key from a dictionary.
function lookup(messages: Messages, key: string): string | PluralMessage | undefined {
    let node: unknown = messages
    for (const part of key.split(".")) {
        node = node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined
    }
    return typeof node === "string" || (node && typeof node === "object" && "other" in node) ? (node as string | PluralMessage) : undefined
}

// Translate a key with `{name}` placeholders. Plural leaves pick their form from `params.count`.
// Unknown keys return the key itself so a gap is visible instead of blank.
export function translate(messages: Messages, locale: Locale, key: MessageKey, params?: MessageParams): string {
    const entry = lookup(messages, key)
    if (entry === undefined) {
        return key
    }
    let text: string
    if (typeof entry === "string") {
        text = entry
    } else {
        const count = Number(params?.count ?? 0)
        text = (count === 0 && entry.zero) || entry[new Intl.PluralRules(locale).select(count)] || entry.other
    }
    return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match)) : text
}
