<script setup lang="ts">
// Saidatela compared side by side with one competitor, with the reasons to pick Saidatela.
import {ArrowRight, Info} from "lucide-vue-next"
import type {MessageKey, MessageParams} from "~~/shared/i18n"
import {comparisonRows, competitors, findCompetitor, saidatelaNotes, saidatelaSupport} from "~~/shared/competitors"
import type {PlanLimits, PlansResponse} from "~~/shared/types/api"
import type {PlanId} from "~~/shared/types/domain"

const config = useRuntimeConfig()
const route = useRoute()
const {t, dateTime, price} = useI18n()
const app = config.public.appName

const competitor = computed(() => findCompetitor(String(route.params.competitor)))
if (!competitor.value) {
    throw createError({statusCode: 404, statusMessage: "Page not found", fatal: true})
}
const current = computed(() => competitor.value!)
const others = computed(() => competitors.filter((item) => item.slug !== current.value.slug))

// Live plan prices like the pricing page, with the baked config as the fallback.
const {data: plansData} = await useFetch<PlansResponse>("/api/plans", {
    default: () => ({plans: config.public.plans as Record<PlanId, PlanLimits>, billingConfigured: Boolean(config.public.billingConfigured), promo: null})
})
const params = computed<MessageParams>(() => {
    const plans = plansData.value.plans
    return {app, name: current.value.name, plus: price(plans.plus.priceEur), max: price(plans.max.priceEur)}
})
// Active signup promo, shown above the call to action as on the pricing page.
const promo = computed(() => plansData.value.promo)
const text = (path: string) => t(`site.compare.competitors.${current.value.key}.${path}` as MessageKey, params.value)
const title = computed(() => `${t("site.compare.vsLead", {app})} ${current.value.name}`)

useSeoMeta({title, description: () => text("summary")})
</script>

<template>
    <div class="shell page-shell">
        <div class="page-heading">
            <p class="eyebrow">
                <NuxtLink to="/compare">{{ t("site.compare.eyebrow") }}</NuxtLink>
            </p>
            <h1>
                {{ t("site.compare.vsLead", {app}) }} <em>{{ current.name }}</em>
            </h1>
            <p>{{ text("intro") }}</p>
        </div>
        <h2 class="compare-section-title">{{ t("site.compare.whyTitle", {app}) }}</h2>
        <div class="grid grid-3">
            <article v-for="reason in current.reasons" :key="reason" class="card">
                <h3>{{ text(`reasons.${reason}.title`) }}</h3>
                <p class="muted"><LinkedText :text="text(`reasons.${reason}.text`)" /></p>
            </article>
        </div>
        <h2 class="compare-section-title">{{ t("site.compare.tableTitle") }}</h2>
        <table class="compare compare-stacked">
            <thead>
                <tr>
                    <th>{{ t("site.compare.feature") }}</th>
                    <th class="compare-own" style="width: 28%">{{ app }}</th>
                    <th style="width: 28%">{{ current.name }}</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="row in comparisonRows" :key="row">
                    <td>
                        <strong>{{ t(`site.compare.rows.${row}`) }}</strong>
                    </td>
                    <td class="compare-own">
                        <span class="platform-label">{{ app }}</span>
                        <div>
                            <SupportBadge :support="saidatelaSupport[row]" />
                            <p v-if="saidatelaNotes.includes(row)" class="feature-note"><Info :size="14" /> {{ t(`site.compare.saidatelaNotes.${row}` as MessageKey) }}</p>
                        </div>
                    </td>
                    <td>
                        <span class="platform-label">{{ current.name }}</span>
                        <div>
                            <SupportBadge :support="current.support[row]" />
                            <p v-if="current.notes.includes(row)" class="feature-note"><Info :size="14" /> {{ text(`notes.${row}`) }}</p>
                        </div>
                    </td>
                </tr>
                <tr>
                    <td>
                        <strong>{{ t("site.compare.price") }}</strong>
                    </td>
                    <td class="compare-own">
                        <span class="platform-label">{{ app }}</span>
                        <span>{{ t("site.compare.saidatelaPrice", params) }}</span>
                    </td>
                    <td>
                        <span class="platform-label">{{ current.name }}</span>
                        <span>{{ text("price") }}</span>
                    </td>
                </tr>
            </tbody>
        </table>
        <ClientOnly>
            <p v-if="promo" class="alert alert-success" style="margin-top: 32px">
                <strong>{{ t("site.pricing.promo", {plan: plansData.plans[promo.plan].name, date: dateTime(promo.endsAt)}) }}</strong> {{ t("site.pricing.promoTail", {app}) }}
            </p>
        </ClientOnly>
        <div class="form-actions" style="margin-top: 32px">
            <NuxtLink class="button button-primary button-large" to="/login">{{ t("site.compare.startFree") }} <ArrowRight class="arrow" :size="17" /></NuxtLink>
            <NuxtLink class="button button-large" to="/features">{{ t("site.compare.seeFeatures") }}</NuxtLink>
        </div>
        <div class="card" style="margin-top: 32px">
            <h3 style="margin: 0 0 12px">{{ t("site.compare.moreTitle") }}</h3>
            <div class="row compare-more">
                <NuxtLink v-for="other in others" :key="other.slug" class="button button-small" :to="`/compare/${other.slug}`">{{ t("site.compare.vsLead", {app}) }} {{ other.name }}</NuxtLink>
                <NuxtLink class="button button-small" to="/compare">{{ t("site.compare.allComparisons") }}</NuxtLink>
            </div>
        </div>
        <p class="compare-disclaimer muted">{{ t("site.compare.disclaimer") }}</p>
    </div>
</template>
