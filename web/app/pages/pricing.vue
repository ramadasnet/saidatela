<script setup lang="ts">
// Subscription page: plan comparison and Creem checkout.
import {Check, Minus} from "lucide-vue-next"
import {isPlanAtLeast, planFeatureList, planIds} from "~~/shared/plans"
import type {FamilySummary, PlanLimits, PlansResponse} from "~~/shared/types/api"
import type {PlanId} from "~~/shared/types/domain"

const {t, dateTime, price} = useI18n()

useSeoMeta({title: () => t("site.pricing.seoTitle"), description: () => t("site.pricing.seoDescription")})

const config = useRuntimeConfig()
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
// Live plan data, billing availability and signup promo resolved on the server; baked config is the fallback.
const {data: plansData} = await useFetch<PlansResponse>("/api/plans", {
    default: () => ({
        plans: config.public.plans as Record<PlanId, PlanLimits>,
        billingConfigured: Boolean(config.public.billingConfigured),
        promo: null
    })
})
const plans = computed(() => plansData.value.plans)
const billingConfigured = computed(() => plansData.value.billingConfigured)
const promo = computed(() => plansData.value.promo)
const {busy, error, run} = useApiAction()
// The plan a signed-in family pays for, so the buttons can tell upgrades, downgrades and the current plan apart.
const {data: family} = await useFetch<FamilySummary>("/api/family", {server: false, lazy: true, immediate: !!auth.user})
const currentPlan = computed(() => (auth.user ? family.value?.paidPlan : undefined))
// ?highlight=<plan> features that plan and preselects its button, for example from the dashboard upgrade links.
const highlighted = computed<PlanId>(() => (planIds.includes(route.query.highlight as PlanId) ? (route.query.highlight as PlanId) : "plus"))
const plansGrid = ref<HTMLElement | null>(null)

// Button label of a plan, relative to the current plan of a signed-in family.
function actionLabel(id: PlanId, plan: PlanLimits): string {
    const current = currentPlan.value
    const soon = id !== "free" && !billingConfigured.value
    let label: string
    if (!current) {
        label = id === "free" ? t("site.pricing.startFree") : t("site.pricing.choose", {plan: plan.name})
    } else if (id === current) {
        return t("site.pricing.yourPlan")
    } else if (isPlanAtLeast(id, current)) {
        label = t("site.pricing.upgradeTo", {plan: plan.name})
    } else {
        label = t(id === "free" ? "site.pricing.downgradeTo" : "site.pricing.switchTo", {plan: plan.name})
    }
    return soon ? `${label} (${t("common.soon")})` : label
}

// Start checkout for a paid plan, sending guests to the login page first. Downgrading to Free is done on the family page.
async function subscribe(plan: PlanId) {
    if (plan === "free") {
        return navigateTo(!auth.user ? "/login" : currentPlan.value && currentPlan.value !== "free" ? "/dashboard/family" : "/dashboard")
    }
    if (!billingConfigured.value) {
        return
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
    if (route.query.highlight) {
        const button = plansGrid.value?.querySelector<HTMLButtonElement>(`[data-plan="${highlighted.value}"]`)
        button?.focus({preventScroll: true})
        button?.scrollIntoView({block: "center", behavior: "smooth"})
    }
    const plan = route.query.plan
    if (!auth.user || !billingConfigured.value || (plan !== "plus" && plan !== "max")) {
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
            <p class="eyebrow">{{ t("site.pricing.eyebrow") }}</p>
            <h1>
                {{ t("site.pricing.titleLead") }} <em>{{ t("site.pricing.titleEmphasis") }}</em>
            </h1>
            <p>{{ t("site.pricing.intro") }}</p>
        </div>
        <div class="alerts">
            <ClientOnly>
                <p v-if="promo" class="alert alert-success">
                    <strong>{{ t("site.pricing.promo", {plan: plans[promo.plan].name, date: dateTime(promo.endsAt)}) }}</strong> {{ t("site.pricing.promoTail", {app: config.public.appName}) }}
                </p>
            </ClientOnly>
            <p v-if="error" class="alert alert-error">{{ error }}</p>
        </div>
        <div ref="plansGrid" class="plans">
            <article v-for="(plan, id) in plans" :key="id" class="plan" :class="{featured: id === highlighted}">
                <div class="plan-head">
                    <h3>{{ plan.name }}</h3>
                    <span v-if="id === 'plus'" class="badge badge-accent">{{ t("site.pricing.mostFamilies") }}</span>
                    <span v-else-if="id === 'max'" class="badge">{{ t("site.pricing.includesMcp") }}</span>
                </div>
                <div class="price">
                    {{ price(plan.priceEur) }} <small v-if="plan.priceEur > 0">{{ t("site.pricing.perYear") }}</small>
                </div>
                <p class="price-note muted">{{ plan.priceEur === 0 ? t("site.pricing.freeForever") : t("site.pricing.perMonth", {price: price(plan.priceEur / 12)}) }}</p>
                <ul>
                    <li v-for="line in planFeatureList(plan, t)" :key="line.text" :class="{off: !line.included}">
                        <Check v-if="line.included" :size="16" />
                        <Minus v-else :size="16" />
                        {{ line.text }}
                    </li>
                </ul>
                <button
                    class="button button-large"
                    :class="[id === 'free' || id === currentPlan ? '' : 'button-primary', {preselected: route.query.highlight && id === highlighted}]"
                    type="button"
                    :data-plan="id"
                    :disabled="busy || id === currentPlan || (id !== 'free' && !billingConfigured)"
                    @click="subscribe(id as PlanId)"
                >
                    {{ actionLabel(id as PlanId, plan) }}
                </button>
            </article>
        </div>
        <p class="muted" style="margin-top: 28px; font-size: 0.88rem">{{ t("site.pricing.vatNote") }}</p>
    </div>
</template>
