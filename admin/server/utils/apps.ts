// Child apps per platform: download links, device counts, and the app, OS and model versions in use.
// Aggregates only, so no family data is exposed.
import {iso} from "../../../web/server/data/rows"
import {query} from "../../../web/server/data/sql"
import {isPushConfigured} from "../../../web/server/domain/devices/push"
import {getSettings} from "../../../web/server/utils/settings"
import type {AppVersionCount, AppsResponse, Platform, PlatformView} from "../../shared/contracts"

export const platforms: Platform[] = ["android", "ios", "macos", "windows"]
const topModels = 8

interface PlatformRow {
    platform: Platform
    total: number
    active: number
    pending: number
    online: number
    unprotected: number
    push_ready: number
    last_paired_at: string | null
}

interface VersionRow {
    platform: Platform
    version: string | null
    devices: number
}

/** Compare dotted versions numerically ("1.10.0" after "1.9.2"); non-numeric parts compare as text. */
export function compareVersions(a: string, b: string): number {
    const left = a.split(/[.+-]/)
    const right = b.split(/[.+-]/)
    for (let index = 0; index < Math.max(left.length, right.length); index++) {
        const x = left[index] ?? "0"
        const y = right[index] ?? "0"
        const difference = /^\d+$/.test(x) && /^\d+$/.test(y) ? Number(x) - Number(y) : x.localeCompare(y)
        if (difference) {
            return difference
        }
    }
    return 0
}

// Group version rows by platform, newest version first, flagging the newest one seen.
function versions(rows: VersionRow[], platform: Platform): AppVersionCount[] {
    const list = rows.filter((row) => row.platform === platform).map((row) => ({version: row.version || "Unknown", devices: Number(row.devices), latest: false}))
    list.sort((a, b) => (a.version === "Unknown" ? 1 : b.version === "Unknown" ? -1 : compareVersions(b.version, a.version)))
    const newest = list.find((item) => item.version !== "Unknown")
    if (newest) {
        newest.latest = true
    }
    return list
}

/** Per-platform overview of the child apps. */
export async function appsOverview(now = new Date()): Promise<AppsResponse> {
    const settings = getSettings()
    const onlineSince = iso(new Date(now.getTime() - settings.devices.heartbeat.offlineAfterMinutes * 60 * 1000))
    const [summary, appVersions, osVersions, models] = await Promise.all([
        query<PlatformRow>(
            `SELECT platform, COUNT(*) AS total,
                SUM(status = 'active') AS active,
                SUM(status = 'pending') AS pending,
                SUM(status = 'active' AND last_seen_at > ?) AS online,
                SUM(status = 'active' AND json_extract(protection, '$.active') = 0) AS unprotected,
                SUM(status = 'active' AND push_token IS NOT NULL AND push_token != '') AS push_ready,
                MAX(paired_at) AS last_paired_at
            FROM devices GROUP BY platform`,
            [onlineSince]
        ),
        query<VersionRow>(`SELECT platform, app_version AS version, COUNT(*) AS devices FROM devices WHERE status = 'active' GROUP BY platform, app_version`),
        query<VersionRow>(`SELECT platform, os_version AS version, COUNT(*) AS devices FROM devices WHERE status = 'active' GROUP BY platform, os_version`),
        query<VersionRow>(`SELECT platform, model AS version, COUNT(*) AS devices FROM devices WHERE status = 'active' GROUP BY platform, model ORDER BY devices DESC`)
    ])
    const views = platforms.map((platform): PlatformView => {
        const row = summary.rows.find((item) => item.platform === platform)
        return {
            platform,
            downloadKey: `app.downloads.${platform}`,
            downloadUrl: settings.app.downloads[platform],
            devices: {
                total: Number(row?.total ?? 0),
                active: Number(row?.active ?? 0),
                pending: Number(row?.pending ?? 0),
                online: Number(row?.online ?? 0),
                unprotected: Number(row?.unprotected ?? 0),
                pushReady: Number(row?.push_ready ?? 0)
            },
            appVersions: versions(appVersions.rows, platform),
            osVersions: versions(osVersions.rows, platform).map(({version, devices}) => ({version, devices})),
            models: models.rows
                .filter((item) => item.platform === platform)
                .slice(0, topModels)
                .map((item) => ({model: item.version || "Unknown", devices: Number(item.devices)})),
            ...(row?.last_paired_at ? {lastPairedAt: row.last_paired_at} : {})
        }
    })
    return {platforms: views, push: {configured: isPushConfigured(), projectId: settings.firebase.projectId}, offlineAfterMinutes: settings.devices.heartbeat.offlineAfterMinutes, measuredAt: iso(now)}
}
