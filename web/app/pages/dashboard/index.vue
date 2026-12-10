<script setup lang="ts">
// Dashboard overview: one card per child, the weekly AI advice and child registration.
import {Plus} from "lucide-vue-next"
import type {MessageKey} from "~~/shared/i18n"
import type {FamilySummary} from "~~/shared/types/api"

definePageMeta({layout: "dashboard", middleware: "auth"})
const {t} = useI18n()
useSeoMeta({title: () => t("dashboard.overview.title")})

const children = useChildrenStore()
const {data: family, refresh: refreshFamily} = await useFetch<FamilySummary>("/api/family")
const adding = ref(false)

const canAddChild = computed(() => Boolean(family.value && children.list.length < family.value.limits.children))

// Time of day greeting, rendered on the client so it follows the parent's clock.
const greeting = ref<MessageKey>("dashboard.overview.greeting")
onMounted(() => {
    const hour = new Date().getHours()
    greeting.value = hour < 5 ? "dashboard.overview.goodNight" : hour < 12 ? "dashboard.overview.goodMorning" : hour < 18 ? "dashboard.overview.goodAfternoon" : "dashboard.overview.goodEvening"
})

// Refresh children periodically so usage and device status stay current.
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
    timer = setInterval(() => children.load(true), 60_000)
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
    <div>
        <div class="page-heading row spread" style="align-items: end">
            <div>
                <p class="eyebrow">{{ family?.name }}</p>
                <h2>{{ t(greeting) }}</h2>
            </div>
            <button class="button button-primary" type="button" :disabled="!canAddChild" :title="canAddChild ? '' : t('dashboard.overview.childLimitReached')" @click="adding = true"><Plus :size="17" /> {{ t("dashboard.overview.addChild") }}</button>
        </div>
        <div class="alerts">
            <p v-if="family && !canAddChild && children.list.length" class="alert alert-info">
                {{ t("dashboard.overview.planLimit", {plan: family.limits.name, count: family.limits.children}) }} <NuxtLink to="/pricing">{{ t("dashboard.overview.upgradeForMore") }}</NuxtLink>
            </p>
            <TimeRequests />
        </div>
        <div v-if="!children.list.length" class="empty">
            <h3>{{ t("dashboard.overview.emptyTitle") }}</h3>
            <p>{{ t("dashboard.overview.emptyText") }}</p>
            <button class="button button-primary" type="button" @click="adding = true"><Plus :size="17" /> {{ t("dashboard.overview.addFirstChild") }}</button>
        </div>
        <div v-else class="grid grid-2">
            <ChildCard v-for="child in children.list" :key="child.id" :child="child" />
        </div>
        <AiAdvice v-if="family?.aiAdvice.enabled && children.list.length" :schedule="family.aiAdvice" />

        <AddChildDialog v-if="adding" @close="adding = false" @created="refreshFamily()" />
    </div>
</template>
