// Family-level helpers shared by the users, subscriptions and stats endpoints: the effective plan in SQL,
// the support access consent of a family, and the subscription summary.
import {iso} from "../../../web/server/data/rows"
import {renewingStatuses} from "../../../web/server/domain/billing/creem"
import {planPriceEur} from "../../../web/server/domain/billing/prices"
import {activeSubscriptionStatuses, effectivePlan, paidPlan, promoPlan} from "../../../web/server/domain/family/entitlement"
import {supportAccessExpiresAt} from "../../../web/server/domain/account/preferences"
import {getSettings} from "../../../web/server/utils/settings"
import type {Doc, FamilyDocument, UserDocument} from "~~/shared/types/domain"
import type {PlanId, SubscriptionSummary, SupportAccess} from "../../shared/contracts"

const statusList = activeSubscriptionStatuses.map((status) => `'${status}'`).join(", ")
const rank = (expression: string) => `(CASE ${expression} WHEN 'max' THEN 2 WHEN 'plus' THEN 1 ELSE 0 END)`

/**
 * SQL expression of a family's effective plan, the same rule as effectivePlan(): the paid plan while the
 * subscription is active, raised to the promo plan while the family's promo runs.
 * @param alias Alias of the families table in the query.
 * @returns The expression and its two parameters (now, promo plan) in order of appearance.
 */
export function effectivePlanSql(alias = "f", now = new Date()): {sql: string; params: string[]} {
    const paid = `(CASE WHEN ${alias}.creem_subscription_status IN (${statusList}) THEN ${alias}.plan ELSE 'free' END)`
    const promo = getSettings().promo.plan
    return {sql: `(CASE WHEN ${alias}.promo_ends_at > ? AND ${rank(`'${promo}'`)} > ${rank(paid)} THEN ? ELSE ${paid} END)`, params: [iso(now), promo]}
}

/** SQL condition for a parent with an active, explicitly timed support consent. */
export function activeSupportConsentSql(alias: string): string {
    return `json_type(${alias}.preferences, '$.supportAccessGrantedAt') = 'text' AND json_extract(${alias}.preferences, '$.supportAccessExpiresAt') > ?`
}

/** SQL condition: some parent of the family `alias.family_id` currently consents to support access. */
export function supportAccessSql(familyColumn: string): string {
    return `EXISTS (SELECT 1 FROM users consent WHERE consent.family_id = ${familyColumn} AND ${activeSupportConsentSql("consent")})`
}

/** Active consent of one parent. */
export function userSupportAccess(user: Doc<UserDocument>, now = new Date()): SupportAccess | null {
    const expiresAt = supportAccessExpiresAt(user.preferences, now)
    return expiresAt ? {grantedByUserId: user._id, grantedByEmail: user.email, grantedAt: user.preferences!.supportAccessGrantedAt!, expiresAt: iso(expiresAt)} : null
}

/** Active consent of a family: the one of its parents that lasts the longest. */
export function familySupportAccess(members: Doc<UserDocument>[], now = new Date()): SupportAccess | null {
    return (
        members
            .map((member) => userSupportAccess(member, now))
            .filter((access): access is SupportAccess => access !== null)
            .sort((a, b) => b.expiresAt.localeCompare(a.expiresAt))[0] ?? null
    )
}

/** Subscription state of a family as shown to admins. */
export function subscriptionSummary(family: Doc<FamilyDocument>, owner: Pick<Doc<UserDocument>, "_id" | "email" | "displayName"> | null, now = new Date()): SubscriptionSummary {
    const paid = paidPlan(family)
    const status = family.creemSubscriptionStatus ?? null
    return {
        familyId: family._id,
        owner: {id: owner?._id ?? family.ownerUserId, email: owner?.email ?? "", ...(owner?.displayName ? {displayName: owner.displayName} : {})},
        plan: family.plan,
        effectivePlan: effectivePlan(family, now) as PlanId,
        status,
        ...(family.creemCustomerId ? {customerId: family.creemCustomerId} : {}),
        ...(family.creemSubscriptionId ? {subscriptionId: family.creemSubscriptionId} : {}),
        ...(family.creemProductId ? {productId: family.creemProductId} : {}),
        ...(family.planPeriodEnd ? {periodEnd: iso(family.planPeriodEnd)} : {}),
        ...(family.promoEndsAt ? {promoEndsAt: iso(family.promoEndsAt)} : {}),
        promoActive: promoPlan(family, now) !== null,
        yearlyEur: paid === "free" ? 0 : planPriceEur(paid, getSettings().plans[paid].priceEur),
        canCancel: Boolean(family.creemSubscriptionId && status && renewingStatuses.has(status)),
        canReactivate: Boolean(family.creemSubscriptionId && status === "scheduled_cancel"),
        createdAt: iso(family.createdAt),
        updatedAt: iso(family.updatedAt)
    }
}
