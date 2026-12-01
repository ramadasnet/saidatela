<script setup lang="ts">
/**
 * Subscription of one family: stored state next to the live Paddle subscription, billing actions and the
 * complimentary promo editor. Every mutation answers the refreshed SubscriptionDetail.
 */
import {ArrowLeft, ArrowRight, Ban, CalendarClock, RefreshCw, RotateCcw, TriangleAlert} from "lucide-vue-next"
import type {PromoUpdate, SubscriptionDetail} from "../../../shared/contracts"

const route = useRoute()
const {$api} = useNuxtApp()
const familyId = computed(() => String(route.params.familyId))
const base = computed(() => `/api/subscriptions/${encodeURIComponent(familyId.value)}`)
const {data, status, error, refresh} = await useFetch<SubscriptionDetail>(base, {$fetch: $api})
const loading = computed(() => status.value === "pending")
const {busy, notice, run} = useAction()
const {confirm} = useConfirm()
const subscription = computed(() => data.value?.subscription)
useHead({title: () => `${subscription.value?.owner.email ?? "Subscription"} · Saidatela Admin`})

/** Runs a subscription mutation and shows the answered state. */
async function mutate(key: string, path: string, success: string, options: {method: "POST" | "PATCH"; body?: PromoUpdate} = {method: "POST"}) {
    const result = await run(key, () => $api<SubscriptionDetail>(`${base.value}${path}`, options), success)
    if (result) data.value = result
    return !!result
}

const sync = () => mutate("sync", "/sync", "Synced from Paddle.")
async function cancel() {
    const end = subscription.value?.periodEnd
    const ok = await confirm({
        title: "Cancel at period end?",
        message: `The subscription stops renewing. The family keeps its plan${end ? ` until ${new Date(end).toLocaleDateString()}` : " until the paid period ends"}, then falls back to Free (or the promo plan while a promo runs).`,
        confirmLabel: "Cancel subscription",
        danger: true
    })
    if (ok) await mutate("cancel", "/cancel", "The subscription will end at the period end.")
}
const reactivate = () => mutate("reactivate", "/reactivate", "The scheduled cancellation was undone. The subscription renews again.")

// Promo editor: the datetime-local value is filled in the browser to avoid timezone hydration mismatches.
const promoInput = ref("")
const minimum = ref("")
const promoRunning = computed(() => !!subscription.value?.promoActive)
function resetPromoInput() {
    const now = new Date()
    minimum.value = toLocalInput(new Date(now.getTime() + 60_000))
    const current = subscription.value?.promoEndsAt ? new Date(subscription.value.promoEndsAt) : null
    promoInput.value = toLocalInput(current && current > now ? current : new Date(now.getTime() + 30 * 86_400_000))
}
onMounted(resetPromoInput)
watch(() => subscription.value?.promoEndsAt, resetPromoInput)

async function savePromo() {
    const endsAt = localInputToIso(promoInput.value)
    if (!endsAt || new Date(endsAt) <= new Date()) {
        notice.value = {tone: "error", text: "Pick a date and time in the future."}
        return
    }
    await mutate("promo", "/promo", promoRunning.value ? "Promo end date updated." : "Promo granted.", {method: "PATCH", body: {endsAt}})
}
async function endPromo() {
    const ok = await confirm({
        title: "End the promo now?",
        message: "The family loses the complimentary plan immediately and falls back to its paid plan, or Free.",
        confirmLabel: "End promo",
        danger: true
    })
    if (ok) await mutate("promo", "/promo", "Promo ended.", {method: "PATCH", body: {endsAt: null}})
}
const money = (cents?: number, currency?: string) => (cents == null ? "—" : formatCents(cents, currency))
</script>

<template>
    <NuxtLink to="/subscriptions" class="back-link"><ArrowLeft :size="16" aria-hidden="true" />Subscriptions</NuxtLink>
    <p v-if="error" class="notice error" role="alert">{{ errorStatus(error) === 404 ? "This family does not exist or was deleted." : errorLabel(error) }}</p>
    <p v-if="loading && !data" class="state" role="status">Loading subscription…</p>
    <button v-if="error && !data" type="button" class="button" @click="refresh()">Retry</button>

    <template v-if="data && subscription">
        <div class="page-heading">
            <div>
                <p class="eyebrow">Subscription</p>
                <h1>{{ subscription.owner.displayName || subscription.owner.email }}</h1>
                <p class="muted small">
                    <NuxtLink :to="`/users/${subscription.owner.id}`" class="text-link">{{ subscription.owner.email }}</NuxtLink> · family <span class="mono">{{ subscription.familyId }}</span>
                </p>
            </div>
            <button type="button" class="icon-button" title="Reload" aria-label="Reload subscription" :disabled="loading || !!busy" @click="refresh()">
                <RefreshCw :size="18" :class="{spin: loading}" aria-hidden="true" />
            </button>
        </div>

        <NoticeBar :notice="notice" />
        <p v-if="!data.billingConfigured" class="notice warning"><TriangleAlert :size="18" aria-hidden="true" /><span>Paddle billing is not configured, so live data and billing actions are unavailable.</span></p>
        <p v-if="data.paddleError" class="notice warning">
            <TriangleAlert :size="18" aria-hidden="true" /><span>Paddle could not be reached: {{ data.paddleError }}. The stored state is shown.</span>
        </p>

        <div class="grid two">
            <section class="card" aria-labelledby="stored-title">
                <div class="card-heading">
                    <h2 id="stored-title">Stored state</h2>
                    <span class="muted small">Updated <DateLabel :value="subscription.updatedAt" relative /></span>
                </div>
                <dl class="details">
                    <dt>Effective plan</dt>
                    <dd><PlanBadge :plan="subscription.effectivePlan" /></dd>
                    <dt>Paid plan</dt>
                    <dd><PlanBadge :plan="subscription.plan" /></dd>
                    <dt>Status</dt>
                    <dd><StatusBadge :status="subscription.status" empty="Never subscribed" /></dd>
                    <dt>Yearly</dt>
                    <dd class="num">{{ subscription.yearlyEur ? formatEur(subscription.yearlyEur) : "—" }}</dd>
                    <dt>Period end</dt>
                    <dd><DateLabel :value="subscription.periodEnd" /></dd>
                    <dt>Customer</dt>
                    <dd class="mono">{{ subscription.customerId || "—" }}</dd>
                    <dt>Subscription</dt>
                    <dd class="mono">{{ subscription.subscriptionId || "—" }}</dd>
                    <dt>Product</dt>
                    <dd class="mono">{{ subscription.productId || "—" }}</dd>
                    <dt>Created</dt>
                    <dd><DateLabel :value="subscription.createdAt" /></dd>
                </dl>
            </section>

            <section class="card" aria-labelledby="paddle-title">
                <div class="card-heading">
                    <h2 id="paddle-title">Live in Paddle</h2>
                </div>
                <dl v-if="data.paddle" class="details">
                    <dt>Status</dt>
                    <dd><StatusBadge :status="data.paddle.status" /></dd>
                    <dt>Product</dt>
                    <dd>
                        {{ data.paddle.productName || "—" }}<span v-if="data.paddle.productId" class="mono secondary">{{ data.paddle.productId }}</span>
                    </dd>
                    <dt>Amount</dt>
                    <dd class="num">{{ money(data.paddle.amountCents, data.paddle.currency) }}</dd>
                    <dt>Current period</dt>
                    <dd><DateLabel :value="data.paddle.currentPeriodStart" date-only /> → <DateLabel :value="data.paddle.currentPeriodEnd" date-only /></dd>
                    <dt>Canceled</dt>
                    <dd><DateLabel :value="data.paddle.canceledAt" /></dd>
                    <dt>Created</dt>
                    <dd><DateLabel :value="data.paddle.createdAt" /></dd>
                    <dt>Id</dt>
                    <dd class="mono">{{ data.paddle.id }}</dd>
                </dl>
                <p v-else class="muted small">{{ !data.billingConfigured ? "Billing is not configured." : data.paddleError ? "Unavailable right now." : "This family has no Paddle subscription." }}</p>
            </section>
        </div>

        <div class="grid two lower">
            <section class="card" aria-labelledby="billing-title">
                <div class="card-heading"><h2 id="billing-title">Billing actions</h2></div>
                <p class="muted small">Changes are applied in Paddle and recorded in the audit log.</p>
                <div class="action-list">
                    <button type="button" class="button" :disabled="!!busy || !data.billingConfigured || !subscription.subscriptionId" @click="sync">
                        <RefreshCw :size="16" aria-hidden="true" />{{ busy === "sync" ? "Syncing…" : "Sync from Paddle" }}
                    </button>
                    <button v-if="subscription.canCancel" type="button" class="button danger" :disabled="!!busy || !data.billingConfigured" @click="cancel">
                        <Ban :size="16" aria-hidden="true" />{{ busy === "cancel" ? "Cancelling…" : "Cancel at period end" }}
                    </button>
                    <button v-if="subscription.canReactivate" type="button" class="button" :disabled="!!busy || !data.billingConfigured" @click="reactivate">
                        <RotateCcw :size="16" aria-hidden="true" />{{ busy === "reactivate" ? "Reactivating…" : "Reactivate" }}
                    </button>
                </div>
            </section>

            <section class="card" aria-labelledby="promo-title">
                <div class="card-heading">
                    <h2 id="promo-title">Complimentary promo</h2>
                    <PlanBadge :plan="data.promoPlan" />
                </div>
                <p class="small">
                    <template v-if="promoRunning"
                        >The family has {{ planNames[data.promoPlan] }} for free until <strong><DateLabel :value="subscription.promoEndsAt" /></strong>.</template
                    >
                    <template v-else-if="subscription.promoEndsAt">The last promo ended <DateLabel :value="subscription.promoEndsAt" />.</template>
                    <template v-else>No promo granted. A promo raises the family to {{ planNames[data.promoPlan] }} until the chosen date.</template>
                </p>
                <form class="promo-form" @submit.prevent="savePromo">
                    <label class="field" for="promo-end">
                        <span>{{ promoRunning ? "Promo ends" : "Grant until" }}</span>
                        <input id="promo-end" v-model="promoInput" class="input" type="datetime-local" :min="minimum" required aria-describedby="promo-hint" />
                        <small id="promo-hint">Your local time; saved with its UTC offset.</small>
                    </label>
                    <div class="actions">
                        <button type="submit" class="button primary" :disabled="!!busy || !promoInput"><CalendarClock :size="16" aria-hidden="true" />{{ busy === "promo" ? "Saving…" : promoRunning ? "Update end date" : "Grant promo" }}</button>
                        <button v-if="promoRunning" type="button" class="button danger" :disabled="!!busy" @click="endPromo">End promo now</button>
                    </div>
                </form>
            </section>
        </div>

        <NuxtLink :to="`/users/${subscription.owner.id}`" class="text-link owner-link">Open the owner's account<ArrowRight :size="14" aria-hidden="true" /></NuxtLink>
    </template>
</template>

<style scoped>
.lower {
    margin-top: 16px;
}
.action-list {
    display: grid;
    gap: 8px;
}
.action-list .button {
    justify-content: flex-start;
}
.promo-form {
    display: grid;
    gap: 12px;
}
.secondary {
    display: block;
    color: var(--ink-2);
    font-size: 0.8rem;
}
.owner-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: var(--touch);
    margin-top: 12px;
}
</style>
