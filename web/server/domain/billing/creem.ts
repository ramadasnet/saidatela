// Creem integration: yearly subscriptions for the Plus and Max plans.
import {Creem} from "creem"
import type {DiscountEntity, SubscriptionEntity, WebhookEventEntity} from "creem/models/components"
import {CreemError} from "creem/models/errors"
import {constructWebhookEventEntity} from "creem/webhooks"
import type {FamilyDocument, PlanId, UserDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {isId} from "../../data/ids"
import {deleteWebhookEvent, findFamilyByCreemCustomer, getFamily, insertWebhookEvent, updateFamily} from "../../data/records"
import {isUniqueViolation} from "../../data/sql"
import {hashSecret} from "../../utils/codes"
import logger from "../../utils/logger"
import {getSettings, isBillingConfigured, requireSetting} from "../../utils/settings"
import {revokeFamilyMcpConnections} from "../mcp/auth"
import {addNotification} from "../notifications/notify"
import {isActiveSubscriptionStatus, paidPlan, planLimits, pruneCustomSchedules} from "../family/entitlement"
import {planPriceEur, resetPlanPrices, setPlanPriceEur} from "./prices"
import {localizedError} from "../../utils/i18n"

// Subscription fields the billing flow reads. Webhook objects and API entities both satisfy it.
type CreemSubscription = Pick<SubscriptionEntity, "id" | "customer" | "product" | "status"> & Partial<Pick<SubscriptionEntity, "items" | "currentPeriodEndDate" | "metadata">>

// A Plus to Max upgrade: the Plus subscription to cancel once Max is paid, and the discount code
// crediting its unused time (none when nothing is left to credit).
interface PlanUpgrade {
    replacesSubscriptionId: string
    discountCode?: string
}

const dayMs = 24 * 60 * 60 * 1000
// Upgrade discount codes tried per owner and Plus period: one expires every upgradeDiscountDays at most.
const maxUpgradeCodeAttempts = 60
// Re-evaluations of one event when the family is changed by a concurrent webhook.
const maxApplyAttempts = 3
// Subscription statuses that renew at the end of the period, so the owner can still downgrade.
export const renewingStatuses = new Set(["active", "trialing", "past_due"])

let client: Creem | undefined
let priceGeneration = 0

// Lazily create the Creem client.
export function getCreem(): Creem {
    if (!client) {
        const settings = getSettings()
        client = new Creem({apiKey: requireSetting(settings.creem.apiKey, "creem.apiKey"), server: settings.creem.server})
    }
    return client
}

// Invalidate the client and any plan prices still being fetched for the old configuration.
export function resetCreem(): void {
    client = undefined
    priceGeneration++
    resetPlanPrices()
}

// Re-export billing configuration check so billing callers keep a single entry point.
export {isBillingConfigured}

// Fetch each paid plan's Creem product once at startup so the displayed prices track the
// merchant of record. A product that cannot be loaded in time, or is not priced in EUR, keeps
// the priceEur fallback from settings.
export async function refreshPlanPrices(): Promise<void> {
    if (!isBillingConfigured()) {
        return
    }
    const plans = getSettings().plans
    const generation = priceGeneration
    await Promise.all(
        (["plus", "max"] as const).map(async (plan) => {
            const productId = plans[plan].creemProductId
            if (!productId) {
                return
            }
            try {
                const product = await getCreem().products.get(productId, {timeoutMs: getSettings().creem.priceTimeoutMs})
                if (generation !== priceGeneration) {
                    return
                }
                if (product.currency === "EUR") {
                    setPlanPriceEur(plan, product.price / 100)
                    logger.info("Billing.prices", `Plan ${plan}`, `${product.price / 100} EUR from product ${productId}`)
                } else {
                    logger.warn("Billing.prices", `Plan ${plan}`, `Product ${productId} is priced in ${product.currency}, keeping the settings price`)
                }
            } catch (error) {
                logger.warn("Billing.prices", `Plan ${plan}`, `Could not load product ${productId}, keeping the settings price`, error)
            }
        })
    )
}

// Map a Creem product id back to a plan.
export function planForProduct(productId: string | undefined): PlanId | null {
    if (!productId) {
        return null
    }
    const plans = getSettings().plans
    if (plans.plus.creemProductId === productId) {
        return "plus"
    }
    if (plans.max.creemProductId === productId) {
        return "max"
    }
    return null
}

/**
 * Percentage off the Max price that credits the unused part of the paid Plus period, minus the
 * admin fee in percentage points of the paid amount. Rounded down, 0 when nothing is left to credit.
 * @param periodStart Start of the current Plus billing period.
 * @param periodEnd End of the current Plus billing period.
 * @param now Moment of the upgrade.
 * @param paidEur Amount paid for the Plus period in EUR, defaults to the current Plus price.
 */
export function upgradeDiscountPercent(periodStart: Date, periodEnd: Date, now = new Date(), paidEur?: number): number {
    const settings = getSettings()
    const total = periodEnd.getTime() - periodStart.getTime()
    const remaining = total > 0 ? Math.min(1, Math.max(0, (periodEnd.getTime() - now.getTime()) / total)) : 0
    const creditEur = (remaining - settings.creem.upgradeFeePercent / 100) * (paidEur ?? planPriceEur("plus", settings.plans.plus.priceEur))
    const maxPriceEur = planPriceEur("max", settings.plans.max.priceEur)
    return maxPriceEur > 0 ? Math.min(100, Math.max(0, Math.floor((creditEur / maxPriceEur) * 100))) : 0
}

/**
 * Amount in EUR paid for the current period of a subscription, before tax and after discounts,
 * taken from its last paid transaction. Undefined when unknown or not paid in EUR.
 */
export async function paidPeriodEur(subscription: SubscriptionEntity): Promise<number | undefined> {
    let transaction = subscription.lastTransaction
    if (!transaction && subscription.lastTransactionId) {
        try {
            transaction = await getCreem().transactions.getById(subscription.lastTransactionId)
        } catch (error) {
            logger.warn("Billing.upgrade", `Subscription ${subscription.id}`, `Could not load transaction ${subscription.lastTransactionId}, crediting the current Plus price`, error)
        }
    }
    if (!transaction || transaction.status !== "paid" || transaction.currency !== "EUR" || (transaction.subscription && transaction.subscription !== subscription.id)) {
        return undefined
    }
    return Math.max(0, transaction.amount - (transaction.discountAmount ?? 0)) / 100
}

// Fetch a discount by code, or null when Creem does not know it.
async function findDiscount(code: string): Promise<DiscountEntity | null> {
    try {
        return await getCreem().discounts.get(undefined, code)
    } catch (error) {
        if (error instanceof CreemError && error.statusCode === 404) {
            return null
        }
        throw error
    }
}

// Whether a discount can still be redeemed on the given product.
function isDiscountUsable(discount: DiscountEntity, productId: string, now: Date): boolean {
    return discount.status === "active" && (!discount.expiryDate || discount.expiryDate > now) && (discount.redeemCount ?? 0) < (discount.maxRedemptions ?? 1) && Boolean(discount.appliesToProducts?.includes(productId))
}

/**
 * Find or create the single-use upgrade discount of the owner for the current Plus period. Codes are
 * derived from the owner email, so an abandoned upgrade reuses the same code while it is valid. A spent
 * or expired code, or one not applying to the Max product, moves on to the next code of the sequence.
 */
async function upgradeDiscountCode(owner: UserDocument, subscription: SubscriptionEntity, percentage: number): Promise<string> {
    const settings = getSettings()
    const maxProductId = requireSetting(settings.plans.max.creemProductId, "plans.max.creemProductId")
    // The seed includes the subscription id and its period start, so a code is never reused for another Plus period.
    const seed = `upgrade:${owner.email.trim().toLowerCase()}:${subscription.id}:${subscription.currentPeriodStartDate?.toISOString()}`
    const now = new Date()
    for (let attempt = 0; attempt < maxUpgradeCodeAttempts; attempt++) {
        // 12 characters at most: "UP" and 10 hex digits (40 bits) of the seed hash.
        const code = `UP${Buffer.from(hashSecret(`${seed}:${attempt}`), "base64url")
            .toString("hex")
            .slice(0, 10)
            .toUpperCase()}`
        const existing = await findDiscount(code)
        if (existing && isDiscountUsable(existing, maxProductId, now)) {
            return code
        }
        if (!existing) {
            try {
                await getCreem().discounts.create({
                    name: `Plus to Max upgrade for ${owner.email}`,
                    code,
                    type: "percentage",
                    percentage,
                    duration: "once",
                    maxRedemptions: 1,
                    expiryDate: new Date(now.getTime() + settings.creem.upgradeDiscountDays * dayMs),
                    appliesToProducts: [maxProductId]
                })
            } catch (error) {
                // A concurrent upgrade request may have created the same code first: reuse it.
                const created = await findDiscount(code)
                if (created && isDiscountUsable(created, maxProductId, now)) {
                    return code
                }
                throw error
            }
            logger.info("Billing.upgrade", `Subscription ${subscription.id}`, `Created a ${percentage}% upgrade discount`)
            return code
        }
    }
    throw localizedError(502, "server.errors.checkoutFailed")
}

// Upgrade details when a family with an active Plus subscription checks out Max, otherwise null.
async function planUpgrade(family: Doc<FamilyDocument>, owner: UserDocument, plan: Exclude<PlanId, "free">): Promise<PlanUpgrade | null> {
    if (plan !== "max" || paidPlan(family) !== "plus" || !family.creemSubscriptionId) {
        return null
    }
    const subscription = await getCreem().subscriptions.get(family.creemSubscriptionId)
    const productId = (typeof subscription.product === "string" ? subscription.product : subscription.product?.id) ?? subscription.items?.[0]?.productId
    if (planForProduct(productId) !== "plus" || !isActiveSubscriptionStatus(subscription.status)) {
        return null
    }
    // Only a paid period is credited: trials and unpaid renewals are replaced without a discount.
    const paid = ["active", "scheduled_cancel"].includes(subscription.status)
    const {currentPeriodStartDate: start, currentPeriodEndDate: end} = subscription
    const percentage = paid && start && end ? upgradeDiscountPercent(start, end, new Date(), await paidPeriodEur(subscription)) : 0
    return {replacesSubscriptionId: subscription.id, discountCode: percentage > 0 ? await upgradeDiscountCode(owner, subscription, percentage) : undefined}
}

// Create a Creem checkout for a paid plan and return its hosted URL. A Plus to Max upgrade gets the
// upgrade discount prefilled, and its Plus subscription is cancelled once the checkout completes.
export async function createCheckoutSession(family: Doc<FamilyDocument>, owner: UserDocument, plan: Exclude<PlanId, "free">): Promise<string> {
    const settings = getSettings()
    const upgrade = await planUpgrade(family, owner, plan)
    const checkout = await getCreem().checkouts.create({
        productId: requireSetting(settings.plans[plan].creemProductId, `plans.${plan}.creemProductId`),
        customer: family.creemCustomerId ? {id: family.creemCustomerId} : {email: owner.email, name: owner.displayName},
        successUrl: `${settings.app.url}/dashboard/family?checkout=success`,
        discountCode: upgrade?.discountCode,
        metadata: {familyId: family._id, plan, ...(upgrade ? {replacesSubscriptionId: upgrade.replacesSubscriptionId} : {})}
    })
    if (!checkout.checkoutUrl) {
        throw localizedError(502, "server.errors.checkoutFailed")
    }
    logger.info("Billing.checkout", `Family ${family._id}`, plan, `Checkout ${checkout.id}`, upgrade ? `Replaces ${upgrade.replacesSubscriptionId}` : "New subscription")
    return checkout.checkoutUrl
}

// End a subscription whose cancellation was already scheduled: it renews again first so the
// immediate cancellation below really ends it now instead of keeping the scheduled date.
async function resumeThenCancel(id: string): Promise<void> {
    await getCreem().subscriptions.resume(id)
    await getCreem().subscriptions.cancel(id, {mode: "immediate"})
}

// Cancel the Plus subscription an upgrade replaced: its unused time was credited on the Max checkout.
// A failure is thrown so the webhook is delivered again: the cancellation is retried until it succeeds.
async function cancelReplacedSubscription(replacedId: unknown, newId: string): Promise<void> {
    if (typeof replacedId !== "string" || !replacedId || replacedId === newId) {
        return
    }
    try {
        const cancelled = await getCreem().subscriptions.cancel(replacedId, {mode: "immediate"})
        // One already scheduled to cancel must renew again before it can be ended right away.
        if (cancelled?.status === "scheduled_cancel") {
            await resumeThenCancel(replacedId)
        }
    } catch (error) {
        // A retry finds it already cancelled when the first attempt succeeded but its response was lost.
        const replaced = await getCreem()
            .subscriptions.get(replacedId)
            .catch(() => null)
        if (replaced?.status === "scheduled_cancel") {
            await resumeThenCancel(replacedId)
        } else if (!replaced || !["canceled", "expired"].includes(replaced.status)) {
            logger.error("Billing.upgrade", `Subscription ${replacedId}`, `Could not cancel after the upgrade to ${newId}, it will be retried`, error)
            throw error
        }
    }
    logger.info("Billing.upgrade", `Subscription ${replacedId}`, `Cancelled, replaced by ${newId}`)
}

// Create a Creem customer portal link so the owner can manage or cancel the subscription.
export async function createPortalSession(family: Doc<FamilyDocument>): Promise<string> {
    if (!family.creemCustomerId) {
        throw localizedError(400, "server.errors.noBillingAccount")
    }
    const links = await getCreem().customers.generateBillingLinks({customerId: family.creemCustomerId})
    return links.customerPortalLink
}

/**
 * Downgrade to Free: cancel the subscription at the end of the paid period, so the family keeps its
 * plan until then. The family is updated right away, the Creem webhooks confirm it afterwards.
 */
export async function scheduleDowngrade(family: Doc<FamilyDocument>): Promise<void> {
    if (!family.creemSubscriptionId || !renewingStatuses.has(family.creemSubscriptionStatus ?? "")) {
        throw localizedError(409, "server.errors.noRenewingSubscription")
    }
    const subscription = await getCreem().subscriptions.cancel(family.creemSubscriptionId, {mode: "scheduled", onExecute: "cancel"})
    // Creem may still report the subscription as active right after scheduling the cancellation.
    const status = ["canceled", "expired"].includes(subscription.status) ? subscription.status : "scheduled_cancel"
    await applySubscription(subscription, status, {familyId: family._id})
    logger.info("Billing.downgrade", `Family ${family._id}`, `Subscription ${subscription.id}`, "Cancels at the end of the period")
}

// Undo a scheduled downgrade: the subscription renews again at the end of the period.
export async function reactivateSubscription(family: Doc<FamilyDocument>): Promise<void> {
    if (!family.creemSubscriptionId || family.creemSubscriptionStatus !== "scheduled_cancel") {
        throw localizedError(409, "server.errors.noScheduledDowngrade")
    }
    const subscription = await getCreem().subscriptions.resume(family.creemSubscriptionId)
    await applySubscription(subscription, subscription.status === "scheduled_cancel" ? "active" : subscription.status, {familyId: family._id})
    logger.info("Billing.reactivate", `Family ${family._id}`, `Subscription ${subscription.id}`, "Renews again")
}

// Persist the plan and subscription status from a Creem subscription object. `replacesSubscriptionId`
// is the subscription an upgrade replaced, defaulting to the one in the subscription metadata.
// The family is written only if its subscription did not change since it was read, otherwise the event is
// evaluated again against the newer state: a concurrent older event cannot bring back a replaced plan.
export async function applySubscription(subscription: CreemSubscription, status: string = subscription.status, options?: {familyId?: string; replacesSubscriptionId?: string}): Promise<void> {
    for (let attempt = 0; attempt < maxApplyAttempts; attempt++) {
        if (await applySubscriptionOnce(subscription, status, options)) {
            return
        }
    }
    throw new Error(`The family of subscription ${subscription.id} kept changing while applying status ${status}`)
}

// Returns false when the family changed under the write, so the caller must evaluate the event again.
async function applySubscriptionOnce(subscription: CreemSubscription, status: string, options?: {familyId?: string; replacesSubscriptionId?: string}): Promise<boolean> {
    const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id
    const metadataFamilyId = subscription.metadata?.familyId
    const family = (options?.familyId && isId(options.familyId) && (await getFamily(options.familyId))) || (isId(metadataFamilyId) && (await getFamily(metadataFamilyId))) || (await findFamilyByCreemCustomer(customerId))
    if (!family) {
        logger.warn("Billing.applySubscription", `Customer ${customerId}`, "No family for this subscription")
        return true
    }
    // Events of the subscription an upgrade replaced never change the plan, whatever their status.
    if (family.creemReplacedSubscriptionId === subscription.id) {
        logger.info("Billing.applySubscription", `Family ${family._id}`, `Ignored status ${status} of upgraded subscription ${subscription.id}`)
        return true
    }
    // A subscription the family moved away from (for example the Plus one an upgrade cancelled) must not end the current plan.
    if (family.creemSubscriptionId && family.creemSubscriptionId !== subscription.id && !isActiveSubscriptionStatus(status)) {
        logger.info("Billing.applySubscription", `Family ${family._id}`, `Ignored status ${status} of replaced subscription ${subscription.id}`)
        return true
    }
    const productId = (typeof subscription.product === "string" ? subscription.product : subscription.product?.id) ?? subscription.items?.[0]?.productId
    const plan = planForProduct(productId)
    const replacedId = options?.replacesSubscriptionId ?? subscription.metadata?.replacesSubscriptionId
    const ended = ["canceled", "expired", "unpaid"].includes(status)
    const nextPlan: PlanId = ended || !plan ? "free" : plan
    const written = await updateFamily(
        family._id,
        {
            plan: nextPlan,
            creemCustomerId: customerId,
            creemSubscriptionId: subscription.id,
            creemSubscriptionStatus: status,
            creemProductId: productId ?? null,
            ...(typeof replacedId === "string" && replacedId && replacedId !== subscription.id ? {creemReplacedSubscriptionId: replacedId} : {}),
            ...(subscription.currentPeriodEndDate ? {planPeriodEnd: subscription.currentPeriodEndDate} : {}),
            updatedAt: new Date()
        },
        family.creemSubscriptionId ?? null
    )
    if (!written) {
        return false
    }
    if (family.plan !== nextPlan) {
        await addNotification(family._id, {type: "plan_changed", title: "server.notifications.planChanged.title", message: "server.notifications.planChanged.message", params: {plan: getSettings().plans[nextPlan].name}})
    }
    await enforceEntitlements({...family, plan: nextPlan, creemSubscriptionStatus: status})
    logger.info("Billing.applySubscription", `Family ${family._id}`, `Plan ${nextPlan}`, `Status ${status}`)
    return true
}

// Entitlements can shrink on downgrade or subscription end: prune what the effective plan no longer
// allows (custom schedules) so nothing keeps being enforced without entitlement.
async function enforceEntitlements(family: Doc<FamilyDocument>): Promise<void> {
    await pruneCustomSchedules(family)
    // A plan without MCP revokes every approved connection of the family.
    if (!planLimits(family).mcp) {
        await revokeFamilyMcpConnections(family._id)
    }
}

// Verify and process a webhook event exactly once: one whose processing fails is released for redelivery.
export async function handleWebhook(rawBody: string, signature: string): Promise<void> {
    const secret = requireSetting(getSettings().creem.webhookSecret, "creem.webhookSecret")
    let event: WebhookEventEntity
    try {
        event = await constructWebhookEventEntity(rawBody, {"creem-signature": signature}, {secret})
    } catch (error) {
        logger.warn("Billing.webhook", "Invalid signature", error)
        throw createError({statusCode: 400, statusMessage: "Invalid webhook signature"})
    }
    try {
        await insertWebhookEvent(event.id, new Date())
    } catch (error) {
        if (isUniqueViolation(error)) {
            logger.info("Billing.webhook", `Event ${event.id}`, "Already processed")
            return
        }
        throw error
    }
    try {
        await processWebhookEvent(event)
    } catch (error) {
        // Forget the event so that Creem's redelivery is processed again instead of skipped as a duplicate.
        await deleteWebhookEvent(event.id).catch((deleteError) => logger.error("Billing.webhook", `Event ${event.id}`, "Could not release the failed event", deleteError))
        throw error
    }
}

// Apply a verified webhook event to the family.
async function processWebhookEvent(event: WebhookEventEntity): Promise<void> {
    switch (event.eventType) {
        case "checkout.completed": {
            const familyId = event.object.metadata?.familyId
            const subscription = event.object.subscription
            if (subscription) {
                const entity = typeof subscription === "string" ? await getCreem().subscriptions.get(subscription) : subscription
                const replacesSubscriptionId = event.object.metadata?.replacesSubscriptionId
                // On a redelivery (a failed cancellation below) the family already holds this subscription: its own
                // events keep it current, so reapplying the checkout copy could bring back a Max that was cancelled since.
                const family = isId(familyId) ? await getFamily(familyId) : null
                const applied = family?.creemSubscriptionId === entity.id && (typeof replacesSubscriptionId !== "string" || family.creemReplacedSubscriptionId === replacesSubscriptionId)
                if (family && applied) {
                    // The cleanup after the family write may be the part that failed: repeat it against the current plan.
                    await enforceEntitlements(family)
                } else {
                    await applySubscription(entity, undefined, {...(isId(familyId) ? {familyId} : {}), ...(typeof replacesSubscriptionId === "string" ? {replacesSubscriptionId} : {})})
                }
                await cancelReplacedSubscription(replacesSubscriptionId, entity.id)
            }
            break
        }
        case "subscription.active":
            await applySubscription(event.object, "active")
            break
        case "subscription.trialing":
            await applySubscription(event.object, "trialing")
            break
        case "subscription.canceled":
            await applySubscription(event.object, "canceled")
            break
        case "subscription.scheduled_cancel":
            await applySubscription(event.object, "scheduled_cancel")
            break
        case "subscription.paid":
            await applySubscription(event.object, "active")
            break
        case "subscription.expired":
            await applySubscription(event.object, "expired")
            break
        case "subscription.unpaid":
            await applySubscription(event.object, "unpaid")
            break
        case "subscription.update":
            await applySubscription(event.object)
            break
        case "subscription.past_due":
            await applySubscription(event.object, "past_due")
            break
        case "subscription.paused":
            await applySubscription(event.object, "paused")
            break
        default:
            logger.debug("Billing.webhook", `Event ${event.id}`, `Ignored type ${event.eventType}`)
    }
}
