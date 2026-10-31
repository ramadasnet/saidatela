<script setup lang="ts">
// Dashboard overview: one card per child plus child registration.
import {Plus} from "lucide-vue-next"
import type {ChildSummary, FamilySummary} from "~~/shared/types/api"

definePageMeta({layout: "dashboard", middleware: "auth"})
useSeoMeta({title: "Dashboard"})

const children = useChildrenStore()
const defaults = useRuntimeConfig().public.screenTimeDefaults as {dailyLimitMinutes: number; window: {start: string; end: string}}
const {data: family, refresh: refreshFamily} = await useFetch<FamilySummary>("/api/family")
const adding = ref(false)
const colors = childColors
const form = ref({name: "", color: colors[0]!})
const {busy, error, run} = useApiAction()

const canAddChild = computed(() => Boolean(family.value && children.list.length < family.value.limits.children))

async function addChild() {
    const child = await run(() => $fetch<ChildSummary>("/api/children", {method: "POST", body: form.value}))
    if (child) {
        children.upsert(child)
        adding.value = false
        form.value = {name: "", color: colors[children.list.length % colors.length]!}
        await refreshFamily()
        await navigateTo(`/dashboard/children/${child.id}`)
    }
}

// Time of day greeting, rendered on the client so it follows the parent's clock.
const greeting = ref("Overview")
onMounted(() => {
    const hour = new Date().getHours()
    greeting.value = hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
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
                <h2>{{ greeting }}</h2>
            </div>
            <button class="button button-primary" type="button" :disabled="!canAddChild" :title="canAddChild ? '' : 'Your plan limit for children is reached'" @click="adding = true"><Plus :size="17" /> Add child</button>
        </div>
        <div class="alerts">
            <p v-if="family && !canAddChild && children.list.length" class="alert alert-info">
                Your {{ family.limits.name }} plan allows {{ family.limits.children }} child{{ family.limits.children === 1 ? "" : "ren" }}. <NuxtLink to="/pricing">Upgrade</NuxtLink> to add more.
            </p>
            <TimeRequests />
        </div>
        <div v-if="!children.list.length" class="empty">
            <h3>Let's set things up</h3>
            <p>Start by adding your first child. You will then register their devices and pair the Saidatela app with a QR code.</p>
            <button class="button button-primary" type="button" @click="adding = true"><Plus :size="17" /> Add your first child</button>
        </div>
        <div v-else class="grid grid-2">
            <ChildCard v-for="child in children.list" :key="child.id" :child="child" />
        </div>

        <OverlayDialog v-if="adding" title="Add a child" @close="adding = false">
            <form class="stack" style="gap: 18px" @submit.prevent="addChild">
                <label class="field">Name <input v-model="form.name" class="input" type="text" required maxlength="60" placeholder="Lucas" /></label>
                <div class="field">
                    Color
                    <div class="swatches" role="radiogroup" aria-label="Color">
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
                    New children start with a {{ formatLimit(defaults.dailyLimitMinutes) }} daily limit from {{ defaults.window.start }} to {{ defaults.window.end }}. You can adjust everything afterwards.
                </p>
                <p v-if="error" class="alert alert-error">{{ error }}</p>
                <div class="form-actions" style="margin-top: 4px">
                    <button class="button button-primary" type="submit" :disabled="busy">Create</button>
                    <button class="button" type="button" @click="adding = false">Cancel</button>
                </div>
            </form>
        </OverlayDialog>
    </div>
</template>
