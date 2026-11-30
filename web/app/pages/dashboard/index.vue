<script setup lang="ts">
// Dashboard overview: one card per child, the weekly AI advices and child registration.
import {Plus} from "lucide-vue-next"
import type {MessageKey} from "~~/shared/i18n"
import type {ChildSummary, FamilySummary} from "~~/shared/types/api"

definePageMeta({layout: "dashboard", middleware: "auth"})
const {t, limit} = useI18n()
useSeoMeta({title: () => t("dashboard.overview.title")})

const children = useChildrenStore()
const defaults = useRuntimeConfig().public.screenTimeDefaults as {dailyLimitMinutes: number; window: {start: string; end: string}}
const {data: family, refresh: refreshFamily} = await useFetch<FamilySummary>("/api/family")
const adding = ref(false)
const colors = childColors
const form = ref({name: "", age: "", color: colors[0]!})
const {busy, error, run} = useApiAction()

const canAddChild = computed(() => Boolean(family.value && children.list.length < family.value.limits.children))

async function addChild() {
    const ageText = String(form.value.age).trim()
    const body = {name: form.value.name, ...(ageText ? {age: Number(ageText)} : {}), color: form.value.color}
    const child = await run(() => $fetch<ChildSummary>("/api/children", {method: "POST", body}))
    if (child) {
        children.upsert(child)
        adding.value = false
        form.value = {name: "", age: "", color: colors[children.list.length % colors.length]!}
        await refreshFamily()
        await navigateTo(`/dashboard/children/${child.id}`)
    }
}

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
        <AiAdvices v-if="family?.aiAdvice.enabled && children.list.length" :schedule="family.aiAdvice" />

        <OverlayDialog v-if="adding" :title="t('dashboard.overview.addChildTitle')" @close="adding = false">
            <form class="stack" style="gap: 18px" @submit.prevent="addChild">
                <label class="field">{{ t("dashboard.fields.name") }} <input v-model="form.name" class="input" type="text" required maxlength="60" :placeholder="t('dashboard.overview.namePlaceholder')" /></label>
                <label class="field"
                    >{{ t("dashboard.fields.ageOptional") }} <input v-model="form.age" class="input compact" type="number" inputmode="numeric" min="1" max="25" step="1" :placeholder="t('dashboard.fields.agePlaceholder')" style="width: 110px"
                /></label>
                <div class="field">
                    {{ t("dashboard.fields.color") }}
                    <div class="swatches" role="radiogroup" :aria-label="t('dashboard.fields.color')">
                        <button
                            v-for="color in colors"
                            :key="color"
                            type="button"
                            class="swatch"
                            :class="{active: form.color === color}"
                            :style="{background: color}"
                            role="radio"
                            :aria-checked="form.color === color"
                            :aria-label="color"
                            @click="form.color = color"
                        />
                    </div>
                </div>
                <p class="muted" style="font-size: 0.88rem; margin: 0">
                    {{ t("dashboard.overview.defaults", {limit: limit(defaults.dailyLimitMinutes), start: defaults.window.start, end: defaults.window.end}) }}
                </p>
                <p v-if="error" class="alert alert-error">{{ error }}</p>
                <div class="form-actions" style="margin-top: 4px">
                    <button class="button button-primary" type="submit" :disabled="busy">{{ t("dashboard.actions.create") }}</button>
                    <button class="button" type="button" @click="adding = false">{{ t("dashboard.actions.cancel") }}</button>
                </div>
            </form>
        </OverlayDialog>
    </div>
</template>
