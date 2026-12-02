// Paddle integration: yearly subscriptions for the Plus and Max plans.
import {ApiError, Environment, LogLevel, Paddle, type EventEntity, type Subscription, type UpdateSubscriptionRequestBody} from "@paddle/paddle-node-sdk"
import type {CheckoutResponse} from "~~/shared/types/api"
import type {Doc, FamilyDocument, PlanId, UserDocument} from "~~/shared/types/domain"
import {isPlanAtLeast} from "~~/shared/plans"
import {isId} from "../../data/ids"
import {deleteWebhookEvent, findFamilyByPaddleCustomer, getFamily, insertWebhookEvent, updateFamily} from "../../data/records"
import {isUniqueViolation} from "../../data/sql"
import {localizedError} from "../../utils/i18n"
import logger from "../../utils/logger"
import {getSettings, isBillingConfigured, requireSetting} from "../../utils/settings"
import {isActiveSubscriptionStatus, planLimits, pruneCustomSchedules} from "../family/entitlement"
import {revokeFamilyMcpConnections} from "../mcp/auth"
import {addNotification} from "../notifications/notify"
import {resetPlanPrices, setPlanPriceEur} from "./prices"

type PaidPlan = Exclude<PlanId, "free">

// Subscription fields the billing flow reads.
export type PaddleSubscription = Pick<Subscription, "id" | "status" | "updatedAt" | "customerId" | "customData" | "currentBillingPeriod" | "scheduledChange"> & {items: {price: {productId: string}}[]}

// Re-evaluations of one subscription when the family is changed by a concurrent webhook.
const maxApplyAttempts = 3
// Subscription statuses that renew at the end of the period, so the owner can still downgrade.
export const renewingStatuses = new Set(["active", "trialing", "past_due"])

let client: Paddle | undefined
let priceGeneration = 0

// Lazily create the Paddle client.
export function getPaddle(): Paddle {
    if (!client) {
        const {apiKey, environment} = getSettings().paddle
        client = new Paddle(requireSetting(apiKey, "paddle.apiKey"), {environment: environment === "production" ? Environment.production : Environment.sandbox, logLevel: LogLevel.warn})
    }
    return client
}

// Invalidate the client and any plan prices still being fetched for the old configuration.
export function resetPaddle(): void {
    client = undefined
    priceGeneration++
    resetPlanPrices()
}

// Re-export billing configuration check so billing callers keep a single entry point.
export {isBillingConfigured}

// Fetch each paid plan's Paddle price once at startup so the displayed prices track the merchant of
// record. A price that cannot be loaded, or is not in EUR, keeps the priceEur fallback from settings.
export async function refreshPlanPrices(): Promise<void> {
    if (!isBillingConfigured()) {
        return
    }
    const plans = getSettings().plans
    const generation = priceGeneration
    await Promise.all(
        (["plus", "max"] as const).map(async (plan) => {
            const priceId = plans[plan].paddle.priceId
            if (!priceId) {
                return
            }
            try {
                const {unitPrice} = await getPaddle().prices.get(priceId)
                if (generation !== priceGeneration) {
                    return
                }
                if (unitPrice.currencyCode === "EUR") {
                    setPlanPriceEur(plan, Number(unitPrice.amount) / 100)
                    logger.info("Billing.prices", `Plan ${plan}`, `${Number(unitPrice.amount) / 100} EUR from price ${priceId}`)
                } else {
                    logger.warn("Billing.prices", `Plan ${plan}`, `Price ${priceId} is in ${unitPrice.currencyCode}, keeping the settings price`)
                }
            } catch (error) {
                logger.warn("Billing.prices", `Plan ${plan}`, `Could not load price ${priceId}, keeping the settings price`, error)
            }
        })
    )
}

// Map a Paddle product id back to a plan. Products are matched instead of prices, so a subscription
// keeps its plan when a new price replaces the one it was bought with.
export function planForProduct(productId: string | undefined): PaidPlan | null {
    const plans = getSettings().plans
    return (["plus", "max"] as const).find((plan) => productId && plans[plan].paddle.productId === productId) ?? null
}

// Product of a subscription that maps to a plan, if any.
function planProduct(subscription: PaddleSubscription): string | undefined {
    return subscription.items.map((item) => item.price.productId).find((productId) => planForProduct(productId))
}

// Stored status: the Paddle one, except for an active subscription that ends with the current period.
export function subscriptionStatus(subscription: Pick<PaddleSubscription, "status" | "scheduledChange">): string {
    return renewingStatuses.has(subscription.status) && subscription.scheduledChange?.action === "cancel" ? "scheduled_cancel" : subscription.status
}

// Paddle customer of the owner, created on the first checkout. A Paddle account can be shared with
// other products, so a customer with the same email may exist already.
async function customerIdFor(family: Doc<FamilyDocument>, owner: UserDocument): Promise<string> {
    if (family.paddleCustomerId) {
        return family.paddleCustomerId
    }
    const existing = (
        await getPaddle()
            .customers.list({email: [owner.email]})
            .next()
    )[0]
    return (existing ?? (await getPaddle().customers.create({email: owner.email, name: owner.displayName}))).id
}

// Subscription of the family that was not canceled yet. One that ended is applied, so a missed webhook cannot block a new checkout.
async function openSubscription(family: Doc<FamilyDocument>): Promise<Subscription | null> {
    if (!family.paddleSubscriptionId) {
        return null
    }
    const subscription = await getPaddle().subscriptions.get(family.paddleSubscriptionId)
    if (subscription.status !== "canceled") {
        return subscription
    }
    await applySubscription(subscription, family._id)
    return null
}

/**
 * Buy a paid plan. Families without a subscription get the checkout URL. An existing subscription is
 * changed in place, prorated by Paddle: without `approved` only what the change costs is returned, and
 * with it the change is applied only if it costs no more than that, so that a saved payment method is
 * never charged more than the owner agreed to.
 */
export async function startCheckout(family: Doc<FamilyDocument>, owner: UserDocument, plan: PaidPlan, approved?: number): Promise<CheckoutResponse> {
    const settings = getSettings()
    const priceId = requireSetting(settings.plans[plan].paddle.priceId, `plans.${plan}.paddle.priceId`)
    const current = await openSubscription(family)
    if (current) {
        return changePlan(family, current, plan, priceId, approved)
    }
    const transaction = await getPaddle().transactions.create({
        items: [{priceId, quantity: 1}],
        customerId: await customerIdFor(family, owner),
        customData: {familyId: family._id, plan},
        checkout: {url: `${settings.app.url}/checkout`}
    })
    if (!transaction.checkout?.url) {
        throw localizedError(502, "server.errors.checkoutFailed")
    }
    logger.info("Billing.checkout", `Family ${family._id}`, plan, `Transaction ${transaction.id}`)
    return {url: transaction.checkout.url}
}

// Preview or apply a plan change on a running subscription.
async function changePlan(family: Doc<FamilyDocument>, subscription: Subscription, plan: PaidPlan, priceId: string, approved?: number): Promise<CheckoutResponse> {
    const currentPlan = planForProduct(planProduct(subscription))
    if (currentPlan === plan) {
        throw localizedError(409, "server.errors.planAlreadyActive")
    }
    // Paddle refuses changes while a payment is due or a cancellation is scheduled.
    if (!["active", "trialing"].includes(subscriptionStatus(subscription))) {
        throw localizedError(409, "server.errors.planChangeBlocked")
    }
    const upgrade = isPlanAtLeast(plan, currentPlan ?? "free")
    const request: UpdateSubscriptionRequestBody = {
        items: [{priceId, quantity: 1}],
        // An upgrade is charged now, the unused time of a switch down is credited on the next bill. Trials are never billed for a change.
        prorationBillingMode: subscription.status === "trialing" ? "do_not_bill" : upgrade ? "prorated_immediately" : "prorated_next_billing_period",
        onPaymentFailure: "prevent_change"
    }
    // Previewed again on confirmation: a trial that ended in the meantime turns a free change into a charged one.
    const totals = (await getPaddle().subscriptions.previewUpdate(subscription.id, request)).immediateTransaction?.details.totals
    const dueNow = Number(totals?.grandTotal ?? 0) / 100
    if (approved === undefined) {
        return {change: {dueNow, currency: totals?.currencyCode ?? subscription.currencyCode}}
    }
    if (dueNow > approved) {
        throw localizedError(409, "server.errors.chargeChanged")
    }
    let updated: Subscription
    try {
        updated = await getPaddle().subscriptions.update(subscription.id, request)
    } catch (error) {
        if (error instanceof ApiError && error.code.startsWith("subscription_payment_declined")) {
            throw localizedError(402, "server.errors.paymentDeclined")
        }
        throw error
    }
    await applySubscription(updated, family._id)
    logger.info("Billing.changePlan", `Family ${family._id}`, `Subscription ${subscription.id}`, `${currentPlan} to ${plan}`)
    return {changed: true}
}

// Create a Paddle customer portal link so the owner can manage or cancel the subscription.
export async function createPortalSession(family: Doc<FamilyDocument>): Promise<string> {
    if (!family.paddleCustomerId) {
        throw localizedError(400, "server.errors.noBillingAccount")
    }
    const session = await getPaddle().customerPortalSessions.create(family.paddleCustomerId, family.paddleSubscriptionId ? [family.paddleSubscriptionId] : [])
    return session.urls.general.overview
}

/**
 * Downgrade to Free: cancel the subscription at the end of the paid period, so the family keeps its
 * plan until then. The family is updated right away, the Paddle webhooks confirm it afterwards.
 */
export async function scheduleDowngrade(family: Doc<FamilyDocument>): Promise<void> {
    if (!family.paddleSubscriptionId || !renewingStatuses.has(family.paddleSubscriptionStatus ?? "")) {
        throw localizedError(409, "server.errors.noRenewingSubscription")
    }
    const subscription = await getPaddle().subscriptions.cancel(family.paddleSubscriptionId, {effectiveFrom: "next_billing_period"})
    await applySubscription(subscription, family._id)
    logger.info("Billing.downgrade", `Family ${family._id}`, `Subscription ${subscription.id}`, "Cancels at the end of the period")
}

// Undo a scheduled downgrade: the subscription renews again at the end of the period.
export async function reactivateSubscription(family: Doc<FamilyDocument>): Promise<void> {
    if (!family.paddleSubscriptionId || family.paddleSubscriptionStatus !== "scheduled_cancel") {
        throw localizedError(409, "server.errors.noScheduledDowngrade")
    }
    const subscription = await getPaddle().subscriptions.update(family.paddleSubscriptionId, {scheduledChange: null})
    await applySubscription(subscription, family._id)
    logger.info("Billing.reactivate", `Family ${family._id}`, `Subscription ${subscription.id}`, "Renews again")
}

// Persist the plan and subscription status from a Paddle subscription. A copy older than the one already
// applied is ignored, and the family is written only if its subscription did not change since it was read,
// otherwise it is evaluated again against the newer state.
export async function applySubscription(subscription: PaddleSubscription, familyId?: string): Promise<void> {
    for (let attempt = 0; attempt < maxApplyAttempts; attempt++) {
        if (await applySubscriptionOnce(subscription, familyId)) {
            return
        }
    }
    throw new Error(`The family of subscription ${subscription.id} kept changing while applying status ${subscription.status}`)
}

// Returns false when the family changed under the write, so the caller must evaluate the subscription again.
async function applySubscriptionOnce(subscription: PaddleSubscription, familyId?: string): Promise<boolean> {
    const {customerId} = subscription
    const productId = planProduct(subscription)
    const plan = planForProduct(productId)
    const id = familyId ?? (subscription.customData as {familyId?: unknown} | null)?.familyId
    const family = (isId(id) && (await getFamily(id))) || (await findFamilyByPaddleCustomer(customerId))
    if (!family) {
        logger.warn("Billing.applySubscription", `Customer ${customerId}`, "No family for this subscription")
        return true
    }
    const status = subscriptionStatus(subscription)
    if (family.paddleSubscriptionId !== subscription.id) {
        // Other products sold from the same Paddle account, and subscriptions the family moved away from, never change its plan.
        if (!plan || !isActiveSubscriptionStatus(status)) {
            logger.info("Billing.applySubscription", `Family ${family._id}`, `Ignored status ${status} of subscription ${subscription.id}`)
            return true
        }
        // Two checkouts opened side by side and both paid: the first stays, the other must be refunded on Paddle.
        if (isActiveSubscriptionStatus(family.paddleSubscriptionStatus)) {
            logger.error("Billing.applySubscription", `Family ${family._id}`, `Ignored duplicate subscription ${subscription.id}, ${family.paddleSubscriptionId} is active`)
            return true
        }
    } else if (Date.parse(subscription.updatedAt) < Date.parse(family.paddleSubscriptionUpdatedAt ?? "")) {
        // A slow webhook can hold a copy read before a plan change that is already applied.
        logger.info("Billing.applySubscription", `Family ${family._id}`, `Ignored outdated copy of subscription ${subscription.id}`)
        return true
    }
    const nextPlan: PlanId = status === "canceled" || !plan ? "free" : plan
    const periodEnd = subscription.scheduledChange?.effectiveAt ?? subscription.currentBillingPeriod?.endsAt
    const written = await updateFamily(
        family._id,
        {
            plan: nextPlan,
            paddleCustomerId: customerId,
            paddleSubscriptionId: subscription.id,
            paddleSubscriptionStatus: status,
            paddleProductId: productId ?? null,
            paddleSubscriptionUpdatedAt: subscription.updatedAt,
            ...(periodEnd ? {planPeriodEnd: new Date(periodEnd)} : {}),
            updatedAt: new Date()
        },
        {id: family.paddleSubscriptionId ?? null, updatedAt: family.paddleSubscriptionUpdatedAt ?? null}
    )
    if (!written) {
        return false
    }
    if (family.plan !== nextPlan) {
        await addNotification(family._id, {type: "plan_changed", title: "server.notifications.planChanged.title", message: "server.notifications.planChanged.message", params: {plan: getSettings().plans[nextPlan].name}})
    }
    await enforceEntitlements({...family, plan: nextPlan, paddleSubscriptionStatus: status})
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
    const secret = requireSetting(getSettings().paddle.webhookSecret, "paddle.webhookSecret")
    let event: EventEntity
    try {
        event = await getPaddle().webhooks.unmarshal(rawBody, secret, signature)
    } catch (error) {
        logger.warn("Billing.webhook", "Invalid signature", error)
        throw createError({statusCode: 400, statusMessage: "Invalid webhook signature"})
    }
    if (!event.eventType.startsWith("subscription.")) {
        logger.debug("Billing.webhook", `Event ${event.eventId}`, `Ignored type ${event.eventType}`)
        return
    }
    try {
        await insertWebhookEvent(event.eventId, new Date())
    } catch (error) {
        if (isUniqueViolation(error)) {
            logger.info("Billing.webhook", `Event ${event.eventId}`, "Already processed")
            return
        }
        throw error
    }
    try {
        // Paddle does not deliver events in order, so the current subscription is applied instead of the copy in the event.
        await applySubscription(await getPaddle().subscriptions.get((event.data as {id: string}).id))
    } catch (error) {
        // Forget the event so that Paddle's redelivery is processed again instead of skipped as a duplicate.
        await deleteWebhookEvent(event.eventId).catch((deleteError) => logger.error("Billing.webhook", `Event ${event.eventId}`, "Could not release the failed event", deleteError))
        throw error
    }
}
