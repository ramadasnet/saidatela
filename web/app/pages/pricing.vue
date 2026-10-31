<script setup lang="ts">
// Subscription page: plan comparison and Creem checkout.
import {Check, Minus} from "lucide-vue-next"
import {planFeatureList} from "~~/shared/plans"
import type {PlanLimits} from "~~/shared/types/api"
import type {PlanId} from "~~/shared/types/domain"

useSeoMeta({title: "Pricing", description: "Free, Plus and Max plans for Saidatela."})

const config = useRuntimeConfig()
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const plans = config.public.plans as Record<PlanId, PlanLimits>
const promo = config.public.promo as {plan: Exclude<PlanId, "free">; endsAt: string}
const promoActive = !!promo.endsAt && Date.parse(promo.endsAt) > Date.now()
const {busy, error, run} = useApiAction()
// Yearly price expressed per month, shown under the price as a reading aid.
const monthly = (priceEur: number) => (priceEur / 12).toLocaleString("en", {minimumFractionDigits: 2, maximumFractionDigits: 2})

// Start checkout for a paid plan, sending guests to the login page first.
async function subscribe(plan: PlanId) {
    if (plan === "free") {
        return navigateTo(auth.user ? "/dashboard" : "/login")
    }
    if (!auth.user) {
        return navigateTo(`/login?redirect=${encodeURIComponent(`/pricing?plan=${plan}`)}`)
    }
    const result = await run(() => $fetch<{url: string}>("/api/billing/checkout", {method: "POST", body: {plan}}))
    if (result?.url) {
        window.location.href = result.url
    }
}

// Continue a checkout the parent started before logging in. The query parameter is consumed and
// cleared once, so navigating back to /pricing?plan=... can never launch a second checkout.
onMounted(async () => {
    const plan = route.query.plan
    if (!auth.user || (plan !== "plus" && plan !== "max")) {
        return
    }
    const query = {...route.query}
    delete query.plan
    await router.replace({query})
    subscribe(plan)
})
</script>

<template>
    <div class="shell page-shell">
        <div class="page-heading">
            <p class="eyebrow">Pricing</p>
            <h1>Simple yearly plans, <em>no surprises.</em></h1>
            <p>Start free with one child and one device. Upgrade when the family grows. Paid plans are billed yearly through Creem and can be cancelled at any time.</p>
        </div>
        <div class="alerts">
            <ClientOnly>
                <p v-if="promoActive" class="alert alert-success">
                    <strong>{{ plans[promo.plan].name }} is free for every family until {{ formatDateTime(promo.endsAt) }}</strong> while we test {{ config.public.appName }}. No payment needed, just sign up.
                </p>
            </ClientOnly>
            <p v-if="error" class="alert alert-error">{{ error }}</p>
        </div>
        <div class="plans">
            <article v-for="(plan, id) in plans" :key="id" class="plan" :class="{featured: id === 'plus'}">
                <div class="plan-head">
                    <h3>{{ plan.name }}</h3>
                    <span v-if="id === 'plus'" class="badge badge-accent">Most families</span>
                    <span v-else-if="id === 'max'" class="badge">Includes MCP</span>
                </div>
                <div class="price">
                    <template v-if="plan.priceEur === 0">0 €</template>
                    <template v-else>{{ plan.priceEur }} € <small>per year</small></template>
                </div>
                <p class="price-note muted">{{ plan.priceEur === 0 ? "Free forever" : `About ${monthly(plan.priceEur)} € a month` }}</p>
                <ul>
                    <li v-for="line in planFeatureList(plan)" :key="line" :class="{off: line.startsWith('No ')}">
                        <Minus v-if="line.startsWith('No ')" :size="16" />
                        <Check v-else :size="16" />
                        {{ line }}
                    </li>
                </ul>
                <button class="button button-large" :class="id === 'free' ? '' : 'button-primary'" type="button" :disabled="busy" @click="subscribe(id as PlanId)">
                    {{ id === "free" ? "Start for free" : `Choose ${plan.name}` }}
                </button>
            </article>
        </div>
        <p class="muted" style="margin-top: 28px; font-size: 0.88rem">Prices include VAT where applicable. You can manage or cancel your subscription from the family page of the dashboard.</p>
    </div>
</template>
