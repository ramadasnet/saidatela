// Competitor comparison data behind the /compare pages. Support levels come from the competitors' public
// websites and help pages; the texts live in the `site.compare` dictionary under each competitor's `key`.
export type Support = "yes" | "partial" | "no"

export const comparisonRows = ["android", "ios", "windows", "macos", "bonuses", "locationSchedules", "openSource", "mcp"] as const
export type ComparisonRow = (typeof comparisonRows)[number]

export type CompetitorKey = "familyLink" | "familySafety" | "qustodio" | "bark" | "nortonFamily"

export type Competitor = {
    slug: string
    key: CompetitorKey
    name: string
    support: Record<ComparisonRow, Support>
    // Rows with a caveat in the dictionary (`site.compare.competitors.<key>.notes.<row>`).
    notes: ComparisonRow[]
    // Reason cards in the dictionary (`site.compare.competitors.<key>.reasons.<reason>`).
    reasons: string[]
}

// Rows with a Saidatela caveat in the dictionary (`site.compare.saidatelaNotes.<row>`).
export const saidatelaNotes: ComparisonRow[] = ["locationSchedules"]
export const saidatelaSupport: Record<ComparisonRow, Support> = {android: "yes", ios: "yes", windows: "yes", macos: "yes", bonuses: "yes", locationSchedules: "yes", openSource: "yes", mcp: "yes"}

export const competitors: Competitor[] = [
    {
        slug: "google-family-link",
        key: "familyLink",
        name: "Google Family Link",
        support: {android: "yes", ios: "no", windows: "no", macos: "no", bonuses: "no", locationSchedules: "no", openSource: "no", mcp: "no"},
        notes: ["ios", "windows", "macos", "bonuses", "locationSchedules"],
        reasons: ["devices", "budget", "accounts"]
    },
    {
        slug: "microsoft-family-safety",
        key: "familySafety",
        name: "Microsoft Family Safety",
        support: {android: "partial", ios: "no", windows: "yes", macos: "no", bonuses: "no", locationSchedules: "no", openSource: "no", mcp: "no"},
        notes: ["android", "ios", "bonuses"],
        reasons: ["devices", "browsers", "offline"]
    },
    {
        slug: "qustodio",
        key: "qustodio",
        name: "Qustodio",
        support: {android: "yes", ios: "yes", windows: "yes", macos: "yes", bonuses: "no", locationSchedules: "no", openSource: "no", mcp: "no"},
        notes: ["locationSchedules"],
        reasons: ["price", "openSource", "privacy"]
    },
    {
        slug: "bark",
        key: "bark",
        name: "Bark",
        support: {android: "yes", ios: "yes", windows: "yes", macos: "yes", bonuses: "no", locationSchedules: "no", openSource: "no", mcp: "no"},
        notes: ["locationSchedules"],
        reasons: ["privacy", "price", "budget"]
    },
    {
        slug: "norton-family",
        key: "nortonFamily",
        name: "Norton Family",
        support: {android: "yes", ios: "yes", windows: "yes", macos: "no", bonuses: "no", locationSchedules: "no", openSource: "no", mcp: "no"},
        notes: ["macos", "locationSchedules"],
        reasons: ["devices", "focus", "offline"]
    }
]

// Look up a competitor by slug; returns undefined for an unknown slug.
export function findCompetitor(slug: string): Competitor | undefined {
    return competitors.find((competitor) => competitor.slug === slug)
}
