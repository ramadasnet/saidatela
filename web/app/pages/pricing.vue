<script setup lang="ts">
// Subscription page: plan comparison and Stripe checkout.
import {Check} from "lucide-vue-next"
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
            <h1 style="font-size: clamp(2rem, 4vw, 3rem)">Simple yearly plans</h1>
            <p>Start free with one child and one device. Upgrade when the family grows. Paid plans are billed yearly through Stripe and can be cancelled at any time.</p>
        </div>
        <p v-if="route.query.checkout === 'cancelled'" class="alert alert-info" style="margin-bottom: 20px">Checkout was cancelled, nothing was charged.</p>
        <ClientOnly>
            <p v-if="promoActive" class="alert alert-success" style="margin-bottom: 20px">
                {{ plans[promo.plan].name }} is free for every family until {{ formatDateTime(promo.endsAt) }} while we test {{ config.public.appName }}. No payment needed, just sign up.
            </p>
        </ClientOnly>
        <p v-if="error" class="alert alert-error" style="margin-bottom: 20px">{{ error }}</p>
        <div class="plans">
            <article v-for="(plan, id) in plans" :key="id" class="plan" :class="{featured: id === 'plus'}">
                <div>
                    <span class="badge" :class="{'badge-teal': id === 'plus', 'badge-sun': id === 'max'}">{{ plan.name }}</span>
                </div>
                <div class="price">
                    <template v-if="plan.priceEur === 0">Free</template>
                    <template v-else>{{ plan.priceEur }} € <small>/ year</small></template>
                </div>
                <ul>
                    <li v-for="line in planFeatureList(plan)" :key="line"><Check :size="16" /> {{ line }}</li>
                </ul>
                <button class="button" :class="id === 'free' ? '' : 'button-primary'" type="button" :disabled="busy" @click="subscribe(id as PlanId)">
                    {{ id === "free" ? "Start for free" : `Choose ${plan.name}` }}
                </button>
            </article>
        </div>
        <p class="muted" style="margin-top: 30px; font-size: 0.9rem">Prices include VAT where applicable. You can manage or cancel your subscription from the family page of the dashboard.</p>
    </div>
</template>
