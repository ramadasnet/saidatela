// Family subscriptions for admins: stored Stripe state, the live Stripe subscription, and support actions that reuse the
// web app's billing flows (sync, scheduled cancellation, reactivation) plus the per-family complimentary promo.
import {createError, getQuery, readValidatedBody, type H3Event} from "h3"
import {z} from "zod"
import {familyFromRow, iso, type FamilyRow} from "../../../web/server/data/rows"
import {execute, one, query, type SqlValue} from "../../../web/server/data/sql"
import {getFamily, getUser, listActiveDevicesByFamily} from "../../../web/server/data/records"
import {applySubscription, getStripe, planItem, reactivateSubscription, scheduleDowngrade, subscriptionStatus} from "../../../web/server/domain/billing/stripe"
import {enqueueCommand} from "../../../web/server/domain/devices/commands"
import {activeSubscriptionStatuses, effectivePlan} from "../../../web/server/domain/family/entitlement"
import {expirePromo} from "../../../web/server/domain/jobs/promo-expiry"
import {addNotification} from "../../../web/server/domain/notifications/notify"
import logger from "../../../web/server/utils/logger"
import {getSettings, isBillingConfigured} from "../../../web/server/utils/settings"
import type {Doc, FamilyDocument} from "~~/shared/types/domain"
import type {StripeSubscriptionView, PlanId, SubscriptionDetail, SubscriptionList} from "../../shared/contracts"
import {effectivePlanSql, subscriptionSummary} from "./family"
import {audited, likeEscape, pageQuery, pageSize, textQuery} from "./store"

const endedStatuses = ["canceled", "incomplete_expired", "unpaid", "paused"]
const inList = (values: readonly string[]) => values.map(() => "?").join(", ")
const maxPromoYears = 5

interface SubscriptionRow extends FamilyRow {
    owner_email: string | null
    owner_name: string | null
}

/** Families with their subscription state, filtered by status category and effective plan. */
export async function listSubscriptions(event: H3Event): Promise<SubscriptionList> {
    const {page, offset} = pageQuery(event)
    const search = textQuery(event, "search")
    const {status, plan} = getQuery(event)
    const now = new Date()
    const where: string[] = []
    const values: SqlValue[] = []
    if (search) {
        where.push(`(f.id = ? OR f.stripe_customer_id = ? OR f.stripe_subscription_id = ? OR lower(o.email) LIKE ? ESCAPE '\\')`)
        values.push(search.toLowerCase(), search, search, `%${likeEscape(search.toLowerCase())}%`)
    }
    if (status === "paying") {
        where.push(`f.stripe_subscription_status IN (${inList(activeSubscriptionStatuses)}) AND f.id != ?`)
        values.push(...activeSubscriptionStatuses, getSettings().review.familyId)
    } else if (status === "scheduled_cancel" || status === "past_due") {
        where.push(`f.stripe_subscription_status = ?`)
        values.push(status)
    } else if (status === "ended") {
        where.push(`f.stripe_subscription_status IN (${inList(endedStatuses)})`)
        values.push(...endedStatuses)
    } else if (status === "promo") {
        where.push(`f.promo_ends_at > ?`)
        values.push(iso(now))
    } else if (status === "none") {
        where.push(`f.stripe_subscription_id IS NULL`)
    }
    if (typeof plan === "string" && ["free", "plus", "max"].includes(plan)) {
        const expression = effectivePlanSql("f", now)
        where.push(`${expression.sql} = ?`)
        values.push(...expression.params, plan)
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : ""
    const from = `FROM families f LEFT JOIN users o ON o.id = f.owner_user_id`
    const [rows, total] = await Promise.all([
        query<SubscriptionRow>(`SELECT f.*, o.email AS owner_email, o.display_name AS owner_name ${from} ${clause} ORDER BY f.updated_at DESC, f.id DESC LIMIT ? OFFSET ?`, [...values, pageSize, offset]),
        one<{total: number}>(`SELECT COUNT(*) AS total ${from} ${clause}`, values)
    ])
    return {
        items: rows.rows.map((row) => subscriptionSummary(familyFromRow(row), row.owner_email ? {_id: row.owner_user_id, email: row.owner_email, displayName: row.owner_name ?? undefined} : null, now)),
        total: total?.total ?? 0,
        page,
        pageSize
    }
}

async function loadFamily(id: string): Promise<Doc<FamilyDocument>> {
    const family = await getFamily(id)
    if (!family) {
        throw createError({statusCode: 404, statusMessage: "Family not found"})
    }
    return family
}

// Live subscription from Stripe, mapped to the fields admins compare with the stored state, with the time the read started.
async function fetchStripeSubscription(id: string) {
    const readAt = new Date().toISOString()
    const subscription = await getStripe().subscriptions.retrieve(id, {expand: ["items.data.price.product"]})
    const item = planItem(subscription) ?? subscription.items.data[0]
    const product = item?.price.product ?? ""
    const time = (seconds: number) => new Date(seconds * 1000).toISOString()
    const view: StripeSubscriptionView = {
        id: subscription.id,
        status: subscriptionStatus(subscription),
        ...(item
            ? {
                  productId: typeof product === "string" ? product : product.id,
                  ...(typeof product === "object" && "name" in product ? {productName: product.name} : {}),
                  ...(item.price.unit_amount === null ? {} : {amountCents: item.price.unit_amount}),
                  currency: item.price.currency.toUpperCase(),
                  currentPeriodStart: time(item.current_period_start),
                  currentPeriodEnd: time(item.current_period_end)
              }
            : {}),
        ...(subscription.canceled_at ? {canceledAt: time(subscription.canceled_at)} : {}),
        createdAt: time(subscription.created)
    }
    return {subscription, view, readAt}
}

/** Stored and live state of one family subscription. */
export async function getSubscriptionDetail(familyId: string): Promise<SubscriptionDetail> {
    const family = await loadFamily(familyId)
    const owner = await getUser(family.ownerUserId)
    const billingConfigured = isBillingConfigured()
    let stripe: StripeSubscriptionView | null = null
    let stripeError: string | undefined
    if (billingConfigured && family.stripeSubscriptionId) {
        try {
            stripe = (await fetchStripeSubscription(family.stripeSubscriptionId)).view
        } catch (error) {
            logger.warn("Admin.subscription", `Family ${family._id}`, "Stripe subscription could not be loaded", error)
            stripeError = "Stripe could not be reached or does not know this subscription"
        }
    }
    return {subscription: subscriptionSummary(family, owner), stripe, ...(stripeError ? {stripeError} : {}), billingConfigured, promoPlan: getSettings().promo.plan}
}

function requireSubscription(family: Doc<FamilyDocument>): string {
    if (!isBillingConfigured()) {
        throw createError({statusCode: 503, statusMessage: "Stripe billing is not configured"})
    }
    if (!family.stripeSubscriptionId) {
        throw createError({statusCode: 409, statusMessage: "This family has no Stripe subscription"})
    }
    return family.stripeSubscriptionId
}

/** Apply the live Stripe subscription to the family, like a webhook would (repairs missed webhooks). */
export async function syncSubscription(event: H3Event, familyId: string): Promise<SubscriptionDetail> {
    const family = await loadFamily(familyId)
    const subscriptionId = requireSubscription(family)
    await audited(event, "subscription.sync", family._id, {subscriptionId}, async () => {
        const {subscription, readAt} = await fetchStripeSubscription(subscriptionId)
        await applySubscription(subscription, readAt, family._id)
    })
    return getSubscriptionDetail(familyId)
}

/** Cancel at the end of the paid period (the owner's downgrade to Free). */
export async function cancelSubscription(event: H3Event, familyId: string): Promise<SubscriptionDetail> {
    const family = await loadFamily(familyId)
    const subscriptionId = requireSubscription(family)
    await audited(event, "subscription.cancel", family._id, {subscriptionId}, () => scheduleDowngrade(family))
    return getSubscriptionDetail(familyId)
}

/** Undo a scheduled cancellation. */
export async function resumeSubscription(event: H3Event, familyId: string): Promise<SubscriptionDetail> {
    const family = await loadFamily(familyId)
    const subscriptionId = requireSubscription(family)
    await audited(event, "subscription.reactivate", family._id, {subscriptionId}, () => reactivateSubscription(family))
    return getSubscriptionDetail(familyId)
}

const promoSchema = z.object({endsAt: z.iso.datetime({offset: true}).nullable()})

/**
 * Grant, extend or end the family's complimentary promo plan (settings promo.plan). Ending it hands the family
 * to the promoExpiry job right away, which prunes what the plan no longer allows, syncs devices and notifies.
 */
export async function updatePromo(event: H3Event, familyId: string): Promise<SubscriptionDetail> {
    const {endsAt} = await readValidatedBody(event, promoSchema.parse)
    const family = await loadFamily(familyId)
    const now = new Date()
    if (endsAt === null) {
        if (!family.promoEndsAt || family.promoEndsAt <= now) {
            throw createError({statusCode: 409, statusMessage: "This family has no running promo"})
        }
        await audited(event, "promo.end", family._id, {previousEndsAt: iso(family.promoEndsAt)}, async () => {
            await execute(`UPDATE families SET promo_ends_at = ?, promo_expired_at = NULL, promo_expiry_claimed_at = NULL, updated_at = ? WHERE id = ?`, [iso(now), iso(now), family._id])
            await expirePromo().catch((error: unknown) => logger.warn("Admin.promo", `Family ${family._id}`, "The promoExpiry job will retry", error))
        })
        return getSubscriptionDetail(familyId)
    }
    const end = new Date(endsAt)
    if (end <= now || end.getTime() > now.getTime() + maxPromoYears * 365 * 24 * 60 * 60 * 1000) {
        throw createError({statusCode: 400, statusMessage: `The promo end must be in the future and within ${maxPromoYears} years`})
    }
    const before = effectivePlan(family, now) as PlanId
    await audited(event, "promo.set", family._id, {plan: getSettings().promo.plan, endsAt: iso(end), previousEndsAt: family.promoEndsAt ? iso(family.promoEndsAt) : null}, async () => {
        await execute(`UPDATE families SET promo_ends_at = ?, promo_expired_at = NULL, promo_expiry_claimed_at = NULL, updated_at = ? WHERE id = ?`, [iso(end), iso(now), family._id])
        const after = effectivePlan({...family, promoEndsAt: end}, now) as PlanId
        if (after !== before) {
            await addNotification(family._id, {type: "plan_changed", title: "server.notifications.planChanged.title", message: "server.notifications.planChanged.message", params: {plan: getSettings().plans[after].name}})
            const devices = await listActiveDevicesByFamily(family._id)
            await Promise.all(devices.map((device) => enqueueCommand(device, "sync")))
        }
    })
    return getSubscriptionDetail(familyId)
}
