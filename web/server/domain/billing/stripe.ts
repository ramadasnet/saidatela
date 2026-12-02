// Stripe integration with Managed Payments (Stripe is the merchant of record): yearly subscriptions for the Plus and Max plans.
import Stripe from "stripe"
import type {CheckoutResponse} from "~~/shared/types/api"
import type {Doc, FamilyDocument, PlanId, UserDocument} from "~~/shared/types/domain"
import {isPlanAtLeast} from "~~/shared/plans"
import {isId} from "../../data/ids"
import {deleteWebhookEvent, findFamilyByStripeCustomer, getFamily, insertWebhookEvent, updateFamily} from "../../data/records"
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
export type StripeSubscription = Pick<Stripe.Subscription, "id" | "status" | "metadata" | "cancel_at_period_end" | "cancel_at" | "ended_at" | "currency"> & {
    customer: string | {id: string}
    items: {data: {id: string; current_period_end: number; price: {product: string | {id: string}}}[]}
}

// Re-evaluations of one subscription when the family is changed by a concurrent webhook.
const maxApplyAttempts = 3
// Subscription statuses that renew at the end of the period, so the owner can still downgrade.
export const renewingStatuses = new Set(["active", "trialing", "past_due"])
// Currencies that Stripe amounts are not given in cents for.
const zeroDecimalCurrencies = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"])

let client: Stripe | undefined
let priceGeneration = 0

// Lazily create the Stripe client.
export function getStripe(): Stripe {
    if (!client) {
        client = new Stripe(requireSetting(getSettings().stripe.secretKey, "stripe.secretKey"), {maxNetworkRetries: 2})
    }
    return client
}

// Invalidate the client and any plan prices still being fetched for the old configuration.
export function resetStripe(): void {
    client = undefined
    priceGeneration++
    resetPlanPrices()
}

// Re-export billing configuration check so billing callers keep a single entry point.
export {isBillingConfigured}

// Stripe amount in minor units to a decimal amount of its currency.
export function fromMinorUnits(amount: number, currency: string): number {
    return zeroDecimalCurrencies.has(currency.toLowerCase()) ? amount : amount / 100
}

// Id of an expandable Stripe field.
function idOf(value: string | {id: string}): string {
    return typeof value === "string" ? value : value.id
}

// Fetch each paid plan's Stripe price once at startup so the displayed prices track the ones sold.
// A price that cannot be loaded, or is not in EUR, keeps the priceEur fallback from settings.
export async function refreshPlanPrices(): Promise<void> {
    if (!isBillingConfigured()) {
        return
    }
    const plans = getSettings().plans
    const generation = priceGeneration
    await Promise.all(
        (["plus", "max"] as const).map(async (plan) => {
            const priceId = plans[plan].stripe.priceId
            if (!priceId) {
                return
            }
            try {
                const price = await getStripe().prices.retrieve(priceId)
                if (generation !== priceGeneration) {
                    return
                }
                if (price.currency === "eur" && price.unit_amount !== null) {
                    setPlanPriceEur(plan, price.unit_amount / 100)
                    logger.info("Billing.prices", `Plan ${plan}`, `${price.unit_amount / 100} EUR from price ${priceId}`)
                } else {
                    logger.warn("Billing.prices", `Plan ${plan}`, `Price ${priceId} is not a fixed EUR amount, keeping the settings price`)
                }
            } catch (error) {
                logger.warn("Billing.prices", `Plan ${plan}`, `Could not load price ${priceId}, keeping the settings price`, error)
            }
        })
    )
}

// Map a Stripe product id back to a plan. Products are matched instead of prices, so a subscription
// keeps its plan when a new price replaces the one it was bought with.
export function planForProduct(productId: string | undefined): PaidPlan | null {
    const plans = getSettings().plans
    return (["plus", "max"] as const).find((plan) => productId && plans[plan].stripe.productId === productId) ?? null
}

// Subscription item whose product maps to a plan, if any.
function planItem(subscription: StripeSubscription): StripeSubscription["items"]["data"][number] | undefined {
    return subscription.items.data.find((item) => planForProduct(idOf(item.price.product)))
}

// Stored status: the Stripe one, except for a renewing subscription that is set to end.
export function subscriptionStatus(subscription: Pick<StripeSubscription, "status" | "cancel_at_period_end" | "cancel_at">): string {
    return renewingStatuses.has(subscription.status) && (subscription.cancel_at_period_end || subscription.cancel_at) ? "scheduled_cancel" : subscription.status
}

// Stripe customer of the family, created and stored on its first checkout.
async function customerIdFor(family: Doc<FamilyDocument>, owner: UserDocument): Promise<string> {
    if (family.stripeCustomerId) {
        return family.stripeCustomerId
    }
    const customer = await getStripe().customers.create({email: owner.email, name: owner.displayName, metadata: {familyId: family._id}})
    await updateFamily(family._id, {stripeCustomerId: customer.id, updatedAt: new Date()})
    return customer.id
}

// Read the live subscription, with the time the read started (see applySubscription).
async function readSubscription(id: string): Promise<{subscription: Stripe.Subscription; readAt: string}> {
    const readAt = new Date().toISOString()
    return {subscription: await getStripe().subscriptions.retrieve(id), readAt}
}

// Subscription of the family that did not end yet. One that ended is applied, so a missed webhook cannot block a new checkout.
async function openSubscription(family: Doc<FamilyDocument>): Promise<Stripe.Subscription | null> {
    if (!family.stripeSubscriptionId) {
        return null
    }
    const {subscription, readAt} = await readSubscription(family.stripeSubscriptionId)
    if (!["canceled", "incomplete_expired"].includes(subscription.status)) {
        return subscription
    }
    await applySubscription(subscription, readAt, family._id)
    return null
}

/**
 * Buy a paid plan. Families without a subscription get a Stripe Checkout URL. An existing subscription
 * is changed in place, prorated by Stripe: without `approved` only what the change costs is returned, and
 * with it the change is applied only if it costs no more than that, so that a saved payment method is
 * never charged more than the owner agreed to.
 */
export async function startCheckout(family: Doc<FamilyDocument>, owner: UserDocument, plan: PaidPlan, approved?: number): Promise<CheckoutResponse> {
    const settings = getSettings()
    const priceId = requireSetting(settings.plans[plan].stripe.priceId, `plans.${plan}.stripe.priceId`)
    const current = await openSubscription(family)
    if (current) {
        return changePlan(family, current, plan, priceId, approved)
    }
    const session = await getStripe().checkout.sessions.create({
        mode: "subscription",
        managed_payments: {enabled: true},
        line_items: [{price: priceId, quantity: 1}],
        customer: await customerIdFor(family, owner),
        client_reference_id: family._id,
        subscription_data: {metadata: {familyId: family._id, plan}},
        locale: "auto",
        success_url: `${settings.app.url}/dashboard/family?checkout=success`,
        cancel_url: `${settings.app.url}/pricing`
    })
    if (!session.url) {
        throw localizedError(502, "server.errors.checkoutFailed")
    }
    logger.info("Billing.checkout", `Family ${family._id}`, plan, `Session ${session.id}`)
    return {url: session.url}
}

// Preview or apply a plan change on a running subscription.
async function changePlan(family: Doc<FamilyDocument>, subscription: Stripe.Subscription, plan: PaidPlan, priceId: string, approved?: number): Promise<CheckoutResponse> {
    const item = planItem(subscription)
    const currentPlan = planForProduct(item ? idOf(item.price.product) : undefined)
    if (!item || currentPlan === plan) {
        throw localizedError(409, "server.errors.planAlreadyActive")
    }
    // A payment that is due or a scheduled cancellation must be sorted out first.
    if (!["active", "trialing"].includes(subscriptionStatus(subscription))) {
        throw localizedError(409, "server.errors.planChangeBlocked")
    }
    const items = [{id: item.id, price: priceId}]
    // An upgrade is charged now, the unused time of a switch down is credited on the next bill. Trials are never billed for a change.
    const upgrade = subscription.status !== "trialing" && isPlanAtLeast(plan, currentPlan ?? "free")
    const prorationBehavior = subscription.status === "trialing" ? "none" : upgrade ? "always_invoice" : "create_prorations"
    const prorationDate = Math.floor(Date.now() / 1000)
    // Previewed again on confirmation: a trial that ended in the meantime turns a free change into a charged one.
    let dueNow = 0
    let currency = subscription.currency
    if (upgrade) {
        const preview = await getStripe().invoices.createPreview({
            customer: idOf(subscription.customer),
            subscription: subscription.id,
            subscription_details: {items, proration_behavior: prorationBehavior, proration_date: prorationDate}
        })
        dueNow = fromMinorUnits(preview.amount_due, preview.currency)
        currency = preview.currency
    }
    if (approved === undefined) {
        return {change: {dueNow, currency: currency.toUpperCase()}}
    }
    if (dueNow > approved) {
        throw localizedError(409, "server.errors.chargeChanged")
    }
    const readAt = new Date().toISOString()
    let updated: Stripe.Subscription
    try {
        updated = await getStripe().subscriptions.update(subscription.id, {
            items,
            proration_behavior: prorationBehavior,
            ...(prorationBehavior === "none" ? {} : {proration_date: prorationDate}),
            // A declined charge fails the request and leaves the subscription unchanged.
            ...(upgrade ? {payment_behavior: "error_if_incomplete" as const} : {})
        })
    } catch (error) {
        if (error instanceof Stripe.errors.StripeCardError) {
            throw localizedError(402, "server.errors.paymentDeclined")
        }
        throw error
    }
    await applySubscription(updated, readAt, family._id)
    logger.info("Billing.changePlan", `Family ${family._id}`, `Subscription ${subscription.id}`, `${currentPlan} to ${plan}`)
    return {changed: true}
}

// Create a Stripe customer portal link so the owner can manage or cancel the subscription.
export async function createPortalSession(family: Doc<FamilyDocument>): Promise<string> {
    if (!family.stripeCustomerId) {
        throw localizedError(400, "server.errors.noBillingAccount")
    }
    const session = await getStripe().billingPortal.sessions.create({customer: family.stripeCustomerId, return_url: `${getSettings().app.url}/dashboard/family`})
    return session.url
}

/**
 * Downgrade to Free: cancel the subscription at the end of the paid period, so the family keeps its
 * plan until then. The family is updated right away, the Stripe webhooks confirm it afterwards.
 */
export async function scheduleDowngrade(family: Doc<FamilyDocument>): Promise<void> {
    if (!family.stripeSubscriptionId || !renewingStatuses.has(family.stripeSubscriptionStatus ?? "")) {
        throw localizedError(409, "server.errors.noRenewingSubscription")
    }
    const readAt = new Date().toISOString()
    const subscription = await getStripe().subscriptions.update(family.stripeSubscriptionId, {cancel_at_period_end: true})
    await applySubscription(subscription, readAt, family._id)
    logger.info("Billing.downgrade", `Family ${family._id}`, `Subscription ${subscription.id}`, "Cancels at the end of the period")
}

// Undo a scheduled downgrade: the subscription renews again at the end of the period.
export async function reactivateSubscription(family: Doc<FamilyDocument>): Promise<void> {
    if (!family.stripeSubscriptionId || family.stripeSubscriptionStatus !== "scheduled_cancel") {
        throw localizedError(409, "server.errors.noScheduledDowngrade")
    }
    const {subscription: current} = await readSubscription(family.stripeSubscriptionId)
    const readAt = new Date().toISOString()
    // The cancellation is either at the period end or at a set date (the customer portal can use both).
    const subscription = await getStripe().subscriptions.update(current.id, current.cancel_at_period_end ? {cancel_at_period_end: false} : {cancel_at: ""})
    await applySubscription(subscription, readAt, family._id)
    logger.info("Billing.reactivate", `Family ${family._id}`, `Subscription ${subscription.id}`, "Renews again")
}

/**
 * Persist the plan and subscription status from a Stripe subscription, read at `readAt`. Stripe
 * subscriptions carry no update time, so a copy read before the one already applied is ignored, and the
 * family is written only if its subscription did not change since it was read, otherwise it is evaluated
 * again against the newer state.
 */
export async function applySubscription(subscription: StripeSubscription, readAt: string, familyId?: string): Promise<void> {
    for (let attempt = 0; attempt < maxApplyAttempts; attempt++) {
        if (await applySubscriptionOnce(subscription, readAt, familyId)) {
            return
        }
    }
    throw new Error(`The family of subscription ${subscription.id} kept changing while applying status ${subscription.status}`)
}

// Returns false when the family changed under the write, so the caller must evaluate the subscription again.
async function applySubscriptionOnce(subscription: StripeSubscription, readAt: string, familyId?: string): Promise<boolean> {
    const customerId = idOf(subscription.customer)
    const item = planItem(subscription)
    const productId = item ? idOf(item.price.product) : undefined
    const plan = planForProduct(productId)
    const id = familyId ?? subscription.metadata?.familyId
    const family = (isId(id) && (await getFamily(id))) || (await findFamilyByStripeCustomer(customerId))
    if (!family) {
        logger.warn("Billing.applySubscription", `Customer ${customerId}`, "No family for this subscription")
        return true
    }
    const status = subscriptionStatus(subscription)
    if (family.stripeSubscriptionId !== subscription.id) {
        // Other products sold from the same Stripe account, and subscriptions the family moved away from, never change its plan.
        if (!plan || !isActiveSubscriptionStatus(status)) {
            logger.info("Billing.applySubscription", `Family ${family._id}`, `Ignored status ${status} of subscription ${subscription.id}`)
            return true
        }
        // Two checkouts opened side by side and both paid: the first stays, the other must be refunded on Stripe.
        if (isActiveSubscriptionStatus(family.stripeSubscriptionStatus)) {
            logger.error("Billing.applySubscription", `Family ${family._id}`, `Ignored duplicate subscription ${subscription.id}, ${family.stripeSubscriptionId} is active`)
            return true
        }
    } else if (Date.parse(readAt) < Date.parse(family.stripeSubscriptionReadAt ?? "")) {
        // A slow webhook can hold a copy read before a plan change that is already applied.
        logger.info("Billing.applySubscription", `Family ${family._id}`, `Ignored outdated copy of subscription ${subscription.id}`)
        return true
    }
    const ended = ["canceled", "incomplete_expired"].includes(status)
    const nextPlan: PlanId = ended || !plan ? "free" : plan
    const periodEnd = ended ? subscription.ended_at : (subscription.cancel_at ?? item?.current_period_end)
    const written = await updateFamily(
        family._id,
        {
            plan: nextPlan,
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscription.id,
            stripeSubscriptionStatus: status,
            stripeProductId: productId ?? null,
            stripeSubscriptionReadAt: readAt,
            ...(periodEnd ? {planPeriodEnd: new Date(periodEnd * 1000)} : {}),
            updatedAt: new Date()
        },
        {id: family.stripeSubscriptionId ?? null, readAt: family.stripeSubscriptionReadAt ?? null}
    )
    if (!written) {
        return false
    }
    if (family.plan !== nextPlan) {
        await addNotification(family._id, {type: "plan_changed", title: "server.notifications.planChanged.title", message: "server.notifications.planChanged.message", params: {plan: getSettings().plans[nextPlan].name}})
    }
    await enforceEntitlements({...family, plan: nextPlan, stripeSubscriptionStatus: status})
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

// Subscription an event is about: subscription events, and completed subscription checkouts.
function eventSubscriptionId(event: Stripe.Event): string | null {
    if (event.type.startsWith("customer.subscription.")) {
        return (event.data.object as Stripe.Subscription).id
    }
    if (event.type === "checkout.session.completed") {
        const {subscription} = event.data.object as Stripe.Checkout.Session
        return subscription ? idOf(subscription) : null
    }
    return null
}

// Verify and process a webhook event exactly once: one whose processing fails is released for redelivery.
export async function handleWebhook(rawBody: string, signature: string): Promise<void> {
    const secret = requireSetting(getSettings().stripe.webhookSecret, "stripe.webhookSecret")
    let event: Stripe.Event
    try {
        event = await getStripe().webhooks.constructEventAsync(rawBody, signature, secret)
    } catch (error) {
        logger.warn("Billing.webhook", "Invalid signature", error)
        throw createError({statusCode: 400, statusMessage: "Invalid webhook signature"})
    }
    const subscriptionId = eventSubscriptionId(event)
    if (!subscriptionId) {
        logger.debug("Billing.webhook", `Event ${event.id}`, `Ignored type ${event.type}`)
        return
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
        // Stripe does not deliver events in order, so the current subscription is applied instead of the copy in the event.
        const {subscription, readAt} = await readSubscription(subscriptionId)
        await applySubscription(subscription, readAt)
    } catch (error) {
        // Forget the event so that Stripe's redelivery is processed again instead of skipped as a duplicate.
        await deleteWebhookEvent(event.id).catch((deleteError) => logger.error("Billing.webhook", `Event ${event.id}`, "Could not release the failed event", deleteError))
        throw error
    }
}
