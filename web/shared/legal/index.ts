// Legal documents, loaded only by their pages instead of being part of the translations every visitor downloads.
// Texts can use {name}, {street}, {city}, {legalForm}, {businessId}, {app}, {url} and {email}.
import type {Locale} from "../i18n"

export type LegalDocumentId = "terms" | "privacy" | "impressum"

export interface LegalText {
    title: string
    // Date of the current version (YYYY-MM-DD).
    updated?: string
    intro?: string
    // A block is a paragraph, or a list when it is an array.
    sections: {title: string; blocks: (string | string[])[]}[]
}

export type LegalTexts = Record<LegalDocumentId, LegalText>

export const legalLoaders: Record<Locale, () => Promise<LegalTexts>> = {
    en: () => import("./en").then((m) => m.default),
    "pt-BR": () => import("./pt-BR").then((m) => m.default),
    de: () => import("./de").then((m) => m.default)
}
