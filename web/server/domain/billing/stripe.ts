// Stripe integration: yearly subscriptions for the Plus and Max plans.
import Stripe from "stripe"
import type {FamilyDocument, PlanId, UserDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {isId} from "../../data/ids"
import {findFamilyByStripeCustomer, getFamily, insertWebhookEvent, updateFamily} from "../../data/records"
import {isUniqueViolation} from "../../data/sql"
import logger from "../../utils/logger"
import {getSettings, requireSetting} from "../../utils/settings"
import {disableMcpForFamily} from "../account/preferences"
import {addNotification} from "../notifications/notify"
import {planLimits, pruneCustomSchedules} from "../family/entitlement"

let client: Stripe | undefined

// Lazily create the Stripe client.
export function stripe(): Stripe {
    if (!client) {
        client = new Stripe(requireSetting(getSettings().stripe.secretKey, "stripe.secretKey"))
    }
    return client
}

// Whether billing is configured at all.
export function isBillingConfigured(): boolean {
    const settings = getSettings()
    return Boolean(settings.stripe.secretKey && (settings.plans.plus.stripePriceId || settings.plans.max.stripePriceId))
}

// Map a Stripe price id back to a plan.
export function planForPrice(priceId: string | undefined): PlanId | null {
    if (!priceId) {
        return null
    }
    const plans = getSettings().plans
    if (plans.plus.stripePriceId === priceId) {
        return "plus"
    }
    if (plans.max.stripePriceId === priceId) {
        return "max"
    }
    return null
}

// Find or create the Stripe customer for a family.
async function customerFor(family: Doc<FamilyDocument>, owner: UserDocument): Promise<string> {
    if (family.stripeCustomerId) {
        return family.stripeCustomerId
    }
    const customer = await stripe().customers.create({email: owner.email, name: owner.displayName, metadata: {familyId: family._id}})
    await updateFamily(family._id, {stripeCustomerId: customer.id, updatedAt: new Date()})
    logger.info("Billing.customer", `Family ${family._id}`, `Customer ${customer.id}`)
    return customer.id
}

// Create a Checkout session for a paid plan.
export async function createCheckoutSession(family: Doc<FamilyDocument>, owner: UserDocument, plan: Exclude<PlanId, "free">): Promise<string> {
    const settings = getSettings()
    const priceId = requireSetting(settings.plans[plan].stripePriceId, `plans.${plan}.stripePriceId`)
    const customer = await customerFor(family, owner)
    const session = await stripe().checkout.sessions.create({
        mode: "subscription",
        customer,
        line_items: [{price: priceId, quantity: 1}],
        allow_promotion_codes: true,
        success_url: `${settings.app.url}/dashboard/family?checkout=success`,
        cancel_url: `${settings.app.url}/pricing?checkout=cancelled`,
        subscription_data: {metadata: {familyId: family._id, plan}},
        metadata: {familyId: family._id, plan}
    })
    logger.info("Billing.checkout", `Family ${family._id}`, plan, `Session ${session.id}`)
    return session.url!
}

// Create a Customer Portal session so the owner can manage or cancel the subscription.
export async function createPortalSession(family: Doc<FamilyDocument>): Promise<string> {
    if (!family.stripeCustomerId) {
        throw createError({statusCode: 400, statusMessage: "This family has no billing account yet"})
    }
    const session = await stripe().billingPortal.sessions.create({customer: family.stripeCustomerId, return_url: `${getSettings().app.url}/dashboard/family`})
    return session.url
}

// Persist the plan and subscription status from a Stripe subscription object.
export async function applySubscription(subscription: Stripe.Subscription): Promise<void> {
    const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id
    const familyId = subscription.metadata?.familyId
    const family = (familyId && isId(familyId) && (await getFamily(familyId))) || (await findFamilyByStripeCustomer(customerId))
    if (!family) {
        logger.warn("Billing.applySubscription", `Customer ${customerId}`, "No family for this subscription")
        return
    }
    const priceId = subscription.items.data[0]?.price.id
    const plan = planForPrice(priceId)
    const ended = ["canceled", "unpaid", "incomplete_expired"].includes(subscription.status)
    const nextPlan: PlanId = ended || !plan ? "free" : plan
    const periodEnd = subscription.items.data[0]?.current_period_end
    await updateFamily(family._id, {
        plan: nextPlan,
        stripeCustomerId: customerId,
        stripeSubscriptionId: subscription.id,
        stripeSubscriptionStatus: subscription.status,
        stripePriceId: priceId ?? null,
        ...(periodEnd ? {planPeriodEnd: new Date(periodEnd * 1000)} : {}),
        updatedAt: new Date()
    })
    if (family.plan !== nextPlan) {
        await addNotification(family._id, {type: "plan_changed", title: "Plan updated", message: `Your family is now on the ${getSettings().plans[nextPlan].name} plan.`})
    }
    // Entitlements can shrink on downgrade or subscription end: prune what the new effective plan
    // no longer allows (custom schedules) so nothing keeps being enforced without entitlement.
    const updatedFamily = {...family, plan: nextPlan, stripeSubscriptionStatus: subscription.status}
    await pruneCustomSchedules(updatedFamily)
    // A plan without MCP turns the opt-in off for every parent and revokes all assistant sessions.
    if (!planLimits(updatedFamily).mcp) {
        await disableMcpForFamily(family._id)
    }
    logger.info("Billing.applySubscription", `Family ${family._id}`, `Plan ${nextPlan}`, `Status ${subscription.status}`)
}

// Verify and process a webhook event exactly once.
export async function handleWebhook(rawBody: string, signature: string): Promise<void> {
    const secret = requireSetting(getSettings().stripe.webhookSecret, "stripe.webhookSecret")
    let event: Stripe.Event
    try {
        event = stripe().webhooks.constructEvent(rawBody, signature, secret)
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
    switch (event.type) {
        case "checkout.session.completed": {
            const session = event.data.object
            if (session.subscription) {
                const subscription = await stripe().subscriptions.retrieve(typeof session.subscription === "string" ? session.subscription : session.subscription.id)
                await applySubscription(subscription)
            }
            break
        }
        case "customer.subscription.created":
        case "customer.subscription.updated":
        case "customer.subscription.deleted":
            await applySubscription(event.data.object)
            break
        default:
            logger.debug("Billing.webhook", `Event ${event.id}`, `Ignored type ${event.type}`)
    }
}
