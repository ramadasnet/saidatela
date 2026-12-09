<script setup lang="ts">
// Family subscriptions with search, status and effective plan filters kept in the URL.
import {RefreshCw, Search, X} from "lucide-vue-next"
import type {SubscriptionList} from "../../../shared/contracts"

useHead({title: "Subscriptions · Saidatela Admin"})
const {$api} = useNuxtApp()
const {filters, apiQuery, update} = useListQuery(["search", "status", "plan"] as const)
const {data, status, error, refresh} = await useFetch<SubscriptionList>("/api/subscriptions", {query: apiQuery, $fetch: $api})
const loading = computed(() => status.value === "pending")
const statuses = [
    {value: "paying", label: "Paying"},
    {value: "scheduled_cancel", label: "Scheduled cancel"},
    {value: "past_due", label: "Past due"},
    {value: "ended", label: "Ended"},
    {value: "promo", label: "Promo running"},
    {value: "none", label: "Never subscribed"}
]

const search = ref(filters.value.search)
watch(
    () => filters.value.search,
    (value) => (search.value = value)
)
const filtered = computed(() => Object.values(filters.value).some(Boolean))
</script>

<template>
    <div class="page-heading">
        <div>
            <p class="eyebrow">Billing</p>
            <h1>Subscriptions</h1>
            <p class="muted small" aria-live="polite">{{ data ? `${formatNumber(data.total)} ${filtered ? "matching" : ""} families` : "Loading…" }}</p>
        </div>
        <button type="button" class="icon-button" title="Refresh subscriptions" aria-label="Refresh subscriptions" :disabled="loading" @click="refresh()">
            <RefreshCw :size="18" :class="{spin: loading}" aria-hidden="true" />
        </button>
    </div>

    <div class="toolbar">
        <form class="search-field" role="search" @submit.prevent="update({search: search.trim()})">
            <label for="subscription-search" class="sr-only">Search by owner email, customer id or subscription id</label>
            <input id="subscription-search" v-model="search" class="input" type="search" placeholder="Email, customer or subscription id" autocomplete="off" />
            <button type="submit" class="icon-button" title="Search" aria-label="Search"><Search :size="18" aria-hidden="true" /></button>
        </form>
        <div class="filters">
            <label class="field">
                <span class="sr-only">Status</span>
                <select class="select" :value="filters.status" @change="update({status: ($event.target as HTMLSelectElement).value})">
                    <option value="">All statuses</option>
                    <option v-for="option in statuses" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
            </label>
            <label class="field">
                <span class="sr-only">Effective plan</span>
                <select class="select" :value="filters.plan" @change="update({plan: ($event.target as HTMLSelectElement).value})">
                    <option value="">All effective plans</option>
                    <option v-for="plan in planIds" :key="plan" :value="plan">{{ planNames[plan] }}</option>
                </select>
            </label>
            <button v-if="filtered" type="button" class="button" @click="update({search: '', status: '', plan: ''})"><X :size="16" aria-hidden="true" />Clear</button>
        </div>
    </div>

    <p v-if="error" class="notice error" role="alert">{{ errorLabel(error) }}</p>

    <section class="card table-card" :class="{loading}" aria-label="Subscriptions">
        <div class="table-scroll">
            <table class="table responsive">
                <thead>
                    <tr>
                        <th scope="col">Owner</th>
                        <th scope="col">Plan</th>
                        <th scope="col">Effective</th>
                        <th scope="col">Status</th>
                        <th scope="col">Yearly</th>
                        <th scope="col">Period end</th>
                        <th scope="col">Promo end</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="item in data?.items" :key="item.familyId">
                        <td class="lead">
                            <NuxtLink :to="`/subscriptions/${item.familyId}`" class="row-link">{{ item.owner.displayName || item.owner.email }}</NuxtLink>
                            <span class="secondary">{{ item.owner.displayName ? item.owner.email : item.subscriptionId || item.customerId || "No Stripe subscription" }}</span>
                            <ReviewBadge v-if="item.review" class="review" />
                        </td>
                        <td data-label="Plan" class="nowrap"><PlanBadge :plan="item.plan" /></td>
                        <td data-label="Effective" class="nowrap"><PlanBadge :plan="item.effectivePlan" /><span v-if="item.promoActive" class="badge info promo">Promo</span></td>
                        <td data-label="Status" class="nowrap"><StatusBadge :status="item.status" /></td>
                        <td data-label="Yearly" class="num">{{ item.yearlyEur ? formatEur(item.yearlyEur) : "—" }}</td>
                        <td data-label="Period end" class="nowrap"><DateLabel :value="item.periodEnd" date-only /></td>
                        <td data-label="Promo end" class="nowrap"><DateLabel :value="item.promoEndsAt" date-only /></td>
                    </tr>
                    <tr v-if="data && !data.items.length" class="empty">
                        <td colspan="7">{{ filtered ? "No subscriptions match these filters." : "No families yet." }}</td>
                    </tr>
                    <tr v-if="!data && loading" class="empty">
                        <td colspan="7" role="status">Loading subscriptions…</td>
                    </tr>
                </tbody>
            </table>
        </div>
    </section>
    <AppPagination v-if="data" :page="data.page" :page-size="data.pageSize" :total="data.total" :disabled="loading" @change="update({page: $event})" />
</template>

<style scoped>
.promo {
    margin-left: 6px;
}
/* Own line below the name. */
.review {
    display: flex;
    width: fit-content;
    margin-top: 4px;
}
</style>
