// Dashboard statistics. Every count is computed by the database in as few queries as possible, because each
// D1 HTTP query is a network round trip.
import {iso} from "../../../web/server/data/rows"
import {one, query} from "../../../web/server/data/sql"
import {planPriceEur} from "../../../web/server/domain/billing/prices"
import {activeSubscriptionStatuses} from "../../../web/server/domain/family/entitlement"
import {getSettings} from "../../../web/server/utils/settings"
import type {PlanId, Platform, Stats} from "../../shared/contracts"
import {platforms} from "./apps"
import {activeSupportConsentSql, effectivePlanSql} from "./family"
import {recentAudit} from "./store"

const day = 24 * 60 * 60 * 1000
const signupDays = 30
const active = activeSubscriptionStatuses.map(() => "?").join(", ")

interface CountsRow {
    users: number
    new24h: number
    new7d: number
    new30d: number
    active7d: number
    active30d: number
    support: number
    families: number
    promo: number
    paying: number
    plus: number
    max: number
    scheduled_cancel: number
    past_due: number
    ended: number
    children: number
    devices: number
    devices_active: number
    devices_pending: number
    devices_online: number
    devices_unprotected: number
    mcp: number
    time_requests: number
}

/** Overall service statistics for the dashboard. */
export async function statistics(now = new Date()): Promise<Stats> {
    const settings = getSettings()
    const ago = (ms: number) => iso(new Date(now.getTime() - ms))
    const instant = iso(now)
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (signupDays - 1) * day)
    const plan = effectivePlanSql("f", now)
    const [counts, plans, devicePlatforms, signups, deviceSignups, audit] = await Promise.all([
        one<CountsRow>(
            `SELECT
                (SELECT COUNT(*) FROM users) AS users,
                (SELECT COUNT(*) FROM users WHERE created_at > ?) AS new24h,
                (SELECT COUNT(*) FROM users WHERE created_at > ?) AS new7d,
                (SELECT COUNT(*) FROM users WHERE created_at > ?) AS new30d,
                (SELECT COUNT(*) FROM users WHERE last_login_at > ?) AS active7d,
                (SELECT COUNT(*) FROM users WHERE last_login_at > ?) AS active30d,
                (SELECT COUNT(DISTINCT family_id) FROM users consent WHERE ${activeSupportConsentSql("consent")}) AS support,
                (SELECT COUNT(*) FROM families) AS families,
                (SELECT COUNT(*) FROM families WHERE promo_ends_at > ?) AS promo,
                (SELECT COUNT(*) FROM families WHERE stripe_subscription_status IN (${active}) AND id != ?) AS paying,
                (SELECT COUNT(*) FROM families WHERE stripe_subscription_status IN (${active}) AND id != ? AND plan = 'plus') AS plus,
                (SELECT COUNT(*) FROM families WHERE stripe_subscription_status IN (${active}) AND id != ? AND plan = 'max') AS max,
                (SELECT COUNT(*) FROM families WHERE stripe_subscription_status = 'scheduled_cancel') AS scheduled_cancel,
                (SELECT COUNT(*) FROM families WHERE stripe_subscription_status = 'past_due') AS past_due,
                (SELECT COUNT(*) FROM families WHERE stripe_subscription_status IN ('canceled', 'incomplete_expired', 'unpaid', 'paused')) AS ended,
                (SELECT COUNT(*) FROM children) AS children,
                (SELECT COUNT(*) FROM devices) AS devices,
                (SELECT COUNT(*) FROM devices WHERE status = 'active') AS devices_active,
                (SELECT COUNT(*) FROM devices WHERE status = 'pending') AS devices_pending,
                (SELECT COUNT(*) FROM devices WHERE status = 'active' AND last_seen_at > ?) AS devices_online,
                (SELECT COUNT(*) FROM devices WHERE status = 'active' AND json_extract(protection, '$.active') = 0) AS devices_unprotected,
                (SELECT COUNT(*) FROM mcp_connections WHERE refresh_expires_at > ?) AS mcp,
                (SELECT COUNT(*) FROM time_requests WHERE status = 'pending' AND expires_at > ?) AS time_requests`,
            [
                ago(day),
                ago(7 * day),
                ago(30 * day),
                ago(7 * day),
                ago(30 * day),
                iso(now),
                instant,
                // The review family's complimentary plan is neither paying nor revenue.
                ...activeSubscriptionStatuses,
                settings.review.familyId,
                ...activeSubscriptionStatuses,
                settings.review.familyId,
                ...activeSubscriptionStatuses,
                settings.review.familyId,
                ago(settings.devices.heartbeat.offlineAfterMinutes * 60 * 1000),
                instant,
                instant
            ]
        ),
        query<{plan: PlanId; total: number}>(`SELECT ${plan.sql} AS plan, COUNT(*) AS total FROM families f GROUP BY 1`, plan.params),
        query<{platform: Platform; total: number}>(`SELECT platform, COUNT(*) AS total FROM devices GROUP BY platform`),
        query<{date: string; total: number}>(`SELECT substr(created_at, 1, 10) AS date, COUNT(*) AS total FROM users WHERE created_at >= ? GROUP BY 1`, [iso(since)]),
        query<{date: string; total: number}>(`SELECT substr(paired_at, 1, 10) AS date, COUNT(*) AS total FROM devices WHERE paired_at >= ? GROUP BY 1`, [iso(since)]),
        recentAudit(10)
    ])
    const c = counts!
    const n = (value: number | null | undefined) => Number(value ?? 0)
    const byPlan: Record<PlanId, number> = {free: 0, plus: 0, max: 0}
    for (const row of plans.rows) {
        byPlan[row.plan] = n(row.total)
    }
    const byPlatform = Object.fromEntries(platforms.map((platform) => [platform, n(devicePlatforms.rows.find((row) => row.platform === platform)?.total)])) as Record<Platform, number>
    const days = Array.from({length: signupDays}, (_, index) => iso(new Date(since.getTime() + index * day)).slice(0, 10))
    return {
        users: {total: n(c.users), new24h: n(c.new24h), new7d: n(c.new7d), new30d: n(c.new30d), active7d: n(c.active7d), active30d: n(c.active30d), supportAccess: n(c.support)},
        families: {total: n(c.families), byPlan, promo: n(c.promo)},
        subscriptions: {
            paying: n(c.paying),
            plus: n(c.plus),
            max: n(c.max),
            scheduledCancel: n(c.scheduled_cancel),
            pastDue: n(c.past_due),
            ended: n(c.ended),
            arrEur: n(c.plus) * planPriceEur("plus", settings.plans.plus.priceEur) + n(c.max) * planPriceEur("max", settings.plans.max.priceEur)
        },
        children: n(c.children),
        devices: {total: n(c.devices), active: n(c.devices_active), pending: n(c.devices_pending), online: n(c.devices_online), unprotected: n(c.devices_unprotected), byPlatform},
        mcpConnections: n(c.mcp),
        pendingTimeRequests: n(c.time_requests),
        signups: days.map((date) => ({date, users: n(signups.rows.find((row) => row.date === date)?.total), devices: n(deviceSignups.rows.find((row) => row.date === date)?.total)})),
        audit,
        measuredAt: iso(now)
    }
}
