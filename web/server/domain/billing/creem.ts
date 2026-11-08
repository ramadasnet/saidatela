// Creem integration: yearly subscriptions for the Plus and Max plans.
import {Creem} from "creem"
import type {SubscriptionEntity, WebhookEventEntity} from "creem/models/components"
import {constructWebhookEventEntity} from "creem/webhooks"
import type {FamilyDocument, PlanId, UserDocument} from "~~/shared/types/domain"
import type {Doc} from "~~/shared/types/domain"
import {isId} from "../../data/ids"
import {findFamilyByCreemCustomer, getFamily, insertWebhookEvent, updateFamily} from "../../data/records"
import {isUniqueViolation} from "../../data/sql"
import logger from "../../utils/logger"
import {getSettings, requireSetting} from "../../utils/settings"
import {disableMcpForFamily} from "../account/preferences"
import {addNotification} from "../notifications/notify"
import {planLimits, pruneCustomSchedules} from "../family/entitlement"
import {setPlanPriceEur} from "./prices"
import {localizedError} from "../../utils/i18n"

// Subscription fields the billing flow reads. Webhook objects and API entities both satisfy it.
type CreemSubscription = Pick<SubscriptionEntity, "id" | "customer" | "product" | "status"> & Partial<Pick<SubscriptionEntity, "items" | "currentPeriodEndDate" | "metadata">>

let client: Creem | undefined

// Lazily create the Creem client.
export function getCreem(): Creem {
    if (!client) {
        const settings = getSettings()
        client = new Creem({apiKey: requireSetting(settings.creem.apiKey, "creem.apiKey"), server: settings.creem.server})
    }
    return client
}

// Whether billing is configured at all.
export function isBillingConfigured(): boolean {
    const settings = getSettings()
    return Boolean(settings.creem.apiKey && (settings.plans.plus.creemProductId || settings.plans.max.creemProductId))
}

// Fetch each paid plan's Creem product once at startup so the displayed prices track the
// merchant of record. A product that cannot be loaded, or is not priced in EUR, keeps the
// priceEur fallback from settings.
export async function refreshPlanPrices(): Promise<void> {
    if (!isBillingConfigured()) {
        return
    }
    const plans = getSettings().plans
    await Promise.all(
        (["plus", "max"] as const).map(async (plan) => {
            const productId = plans[plan].creemProductId
            if (!productId) {
                return
            }
            try {
                const product = await getCreem().products.get(productId)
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

// Create a Creem checkout for a paid plan and return its hosted URL.
export async function createCheckoutSession(family: Doc<FamilyDocument>, owner: UserDocument, plan: Exclude<PlanId, "free">): Promise<string> {
    const settings = getSettings()
    const checkout = await getCreem().checkouts.create({
        productId: requireSetting(settings.plans[plan].creemProductId, `plans.${plan}.creemProductId`),
        customer: family.creemCustomerId ? {id: family.creemCustomerId} : {email: owner.email, name: owner.displayName},
        successUrl: `${settings.app.url}/dashboard/family?checkout=success`,
        metadata: {familyId: family._id, plan}
    })
    if (!checkout.checkoutUrl) {
        throw localizedError(502, "server.errors.checkoutFailed")
    }
    logger.info("Billing.checkout", `Family ${family._id}`, plan, `Checkout ${checkout.id}`)
    return checkout.checkoutUrl
}

// Create a Creem customer portal link so the owner can manage or cancel the subscription.
export async function createPortalSession(family: Doc<FamilyDocument>): Promise<string> {
    if (!family.creemCustomerId) {
        throw localizedError(400, "server.errors.noBillingAccount")
    }
    const links = await getCreem().customers.generateBillingLinks({customerId: family.creemCustomerId})
    return links.customerPortalLink
}

// Persist the plan and subscription status from a Creem subscription object.
export async function applySubscription(subscription: CreemSubscription, status: string = subscription.status, options?: {familyId?: string}): Promise<void> {
    const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id
    const metadataFamilyId = subscription.metadata?.familyId
    const family = (options?.familyId && isId(options.familyId) && (await getFamily(options.familyId))) || (isId(metadataFamilyId) && (await getFamily(metadataFamilyId))) || (await findFamilyByCreemCustomer(customerId))
    if (!family) {
        logger.warn("Billing.applySubscription", `Customer ${customerId}`, "No family for this subscription")
        return
    }
    const productId = (typeof subscription.product === "string" ? subscription.product : subscription.product?.id) ?? subscription.items?.[0]?.productId
    const plan = planForProduct(productId)
    const ended = ["canceled", "expired", "unpaid"].includes(status)
    const nextPlan: PlanId = ended || !plan ? "free" : plan
    await updateFamily(family._id, {
        plan: nextPlan,
        creemCustomerId: customerId,
        creemSubscriptionId: subscription.id,
        creemSubscriptionStatus: status,
        creemProductId: productId ?? null,
        ...(subscription.currentPeriodEndDate ? {planPeriodEnd: subscription.currentPeriodEndDate} : {}),
        updatedAt: new Date()
    })
    if (family.plan !== nextPlan) {
        await addNotification(family._id, {type: "plan_changed", title: "server.notifications.planChanged.title", message: "server.notifications.planChanged.message", params: {plan: getSettings().plans[nextPlan].name}})
    }
    // Entitlements can shrink on downgrade or subscription end: prune what the new effective plan
    // no longer allows (custom schedules) so nothing keeps being enforced without entitlement.
    const updatedFamily = {...family, plan: nextPlan, creemSubscriptionStatus: status}
    await pruneCustomSchedules(updatedFamily)
    // A plan without MCP turns the opt-in off for every parent and revokes all assistant sessions.
    if (!planLimits(updatedFamily).mcp) {
        await disableMcpForFamily(family._id)
    }
    logger.info("Billing.applySubscription", `Family ${family._id}`, `Plan ${nextPlan}`, `Status ${status}`)
}

// Verify and process a webhook event exactly once.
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
    switch (event.eventType) {
        case "checkout.completed": {
            const familyId = event.object.metadata?.familyId
            const subscription = event.object.subscription
            if (subscription) {
                await applySubscription(typeof subscription === "string" ? await getCreem().subscriptions.get(subscription) : subscription, undefined, isId(familyId) ? {familyId} : undefined)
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
