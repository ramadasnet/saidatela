import {describe, expect, test} from "bun:test"
import {locales, matchLocale, negotiateLocale, translate} from "../shared/i18n"
import de from "../shared/i18n/de"
import en from "../shared/i18n/en"
import ptBR from "../shared/i18n/pt-BR"

;(globalThis as Record<string, unknown>).createError = (options: {statusCode: number; statusMessage: string; message?: string}) => Object.assign(new Error(options.message ?? options.statusMessage), options)

const {localized, renderNotification} = await import("../server/domain/notifications/notify")
const {localizedError, setLocaleResolver, tr} = await import("../server/utils/i18n")

const dictionaries = {en, "pt-BR": ptBR, de} as const

// Every leaf of a dictionary with its dotted path.
function leaves(value: unknown, prefix = ""): Map<string, string> {
    const result = new Map<string, string>()
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        const path = prefix ? `${prefix}.${key}` : key
        if (typeof child === "string") {
            result.set(path, child)
        } else {
            for (const [nested, text] of leaves(child, path)) {
                result.set(nested, text)
            }
        }
    }
    return result
}

// Placeholder names used in a text, sorted.
function placeholders(text: string): string[] {
    return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]))].sort()
}

describe("locale negotiation", () => {
    test("matches supported languages and regional variants", () => {
        expect(matchLocale("pt")).toBe("pt-BR")
        expect(matchLocale("pt-PT")).toBe("pt-BR")
        expect(matchLocale("de-AT")).toBe("de")
        expect(matchLocale("fr")).toBeNull()
    })

    test("honours Accept-Language weights", () => {
        expect(negotiateLocale("fr-FR,fr;q=0.9,de;q=0.8,en;q=0.5")).toBe("de")
        expect(negotiateLocale("pt-BR,pt;q=0.9")).toBe("pt-BR")
        expect(negotiateLocale("ja")).toBeNull()
    })
})

describe("dictionaries", () => {
    const english = leaves(en)

    for (const locale of locales) {
        test(`${locale} has every key with the same placeholders`, () => {
            const translated = leaves(dictionaries[locale])
            expect([...translated.keys()].sort()).toEqual([...english.keys()].sort())
            for (const [key, text] of english) {
                expect(typeof translated.get(key), key).toBe("string")
                const own = placeholders(translated.get(key) ?? "")
                // Plural "one" forms may spell out the count instead of using {count}.
                const expected = placeholders(text).filter((name) => !(name === "count" && !own.includes("count")))
                expect(own, key).toEqual(expected)
            }
        })
    }

    test("plural forms follow the count", () => {
        expect(translate(en, "en", "common.time.minutes", {count: 1})).toBe("1 minute")
        expect(translate(en, "en", "common.time.minutes", {count: 5})).toBe("5 minutes")
        expect(translate(de, "de", "common.time.minutes", {count: 5})).toContain("5")
    })

    test("a missing key returns the key", () => {
        expect(translate(en, "en", "missing.key" as never)).toBe("missing.key")
    })
})

describe("server translations", () => {
    test("errors keep an English status text and carry the translated message", () => {
        setLocaleResolver(() => "de")
        try {
            const error = localizedError(404, "server.errors.childNotFound") as unknown as {statusCode: number; statusMessage: string; message: string}
            expect(error.statusCode).toBe(404)
            expect(error.statusMessage).toBe("Child not found")
            expect(error.message).toBe(tr("server.errors.childNotFound", undefined, "de"))
            expect(error.message).not.toBe("Child not found")
        } finally {
            setLocaleResolver(() => undefined)
        }
    })

    test("notifications render plural phrases and dates in the reader language", () => {
        const promo = {title: "server.notifications.promoEnded.title", message: "server.notifications.promoEnded.message", params: {promo: "Max", plan: "Free", children: 1, devices: 2}} as const
        const english = renderNotification(promo, "en", "UTC")
        expect(english.title).toBe("Free Max ended")
        expect(english.message).toContain("only the first child and 2 devices per child")
        const german = renderNotification(promo, "de", "UTC")
        expect(german.message).not.toBe(english.message)
        expect(german.message).not.toContain("{")

        const pin = renderNotification({title: "server.notifications.codeUnlock.title", message: "server.notifications.codeUnlock.message", params: {device: "Pixel", reactivateAt: "2026-05-01T18:30:00.000Z"}}, "pt-BR", "America/Sao_Paulo")
        expect(pin.message).toContain("Pixel")
        expect(pin.message).toContain("15:30")
        expect(pin.message).not.toContain("2026-05-01T")

        for (const locale of ["en", "pt-BR", "de"] as const) {
            const paired = renderNotification({title: "server.notifications.devicePaired.title", message: "server.notifications.devicePaired.messageWithChild", params: {device: "Pixel", child: "Noah"}}, locale, "UTC")
            expect(paired.message).toContain("Pixel")
            expect(paired.message).toContain("Noah")
            expect(paired.message).not.toContain("{")
        }
    })

    test("a stored notification whose keys were removed falls back to its saved English text", () => {
        const saved = {
            _id: "n1",
            familyId: "f1",
            type: "pin_unlock",
            title: "Device unblocked with PIN",
            message: "Pixel was unblocked with the offline PIN.",
            createdAt: new Date(),
            i18n: {title: "server.notifications.pinUnlock.title", message: "server.notifications.pinUnlock.messageManual", params: {device: "Pixel"}}
        }
        expect(localized(saved as never, "de", "UTC")).toEqual({title: "Device unblocked with PIN", message: "Pixel was unblocked with the offline PIN."})
    })
})
