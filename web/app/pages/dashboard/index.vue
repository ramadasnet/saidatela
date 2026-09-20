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
const form = ref({name: "", color: "#2f5bea"})
const {busy, error, run} = useApiAction()
const colors = ["#2f5bea", "#16a394", "#f7b234", "#ef5f5f", "#8b5cf6", "#ec4899"]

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

// Refresh children periodically so usage and device status stay current.
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
    timer = setInterval(() => children.load(true), 60_000)
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
    <div>
        <div class="page-heading row spread">
            <div>
                <p class="eyebrow">{{ family?.name }}</p>
                <h2 style="margin: 0">Overview</h2>
            </div>
            <button class="button button-primary" type="button" :disabled="!canAddChild" :title="canAddChild ? '' : 'Your plan limit for children is reached'" @click="adding = true"><Plus :size="17" /> Add child</button>
        </div>
        <p v-if="family && !canAddChild" class="alert alert-info" style="margin-bottom: 20px">
            Your {{ family.limits.name }} plan allows {{ family.limits.children }} child{{ family.limits.children === 1 ? "" : "ren" }}. <NuxtLink to="/pricing" style="text-decoration: underline">Upgrade</NuxtLink> to add more.
        </p>
        <TimeRequests style="margin-bottom: 20px" />
        <div v-if="!children.list.length" class="empty">
            <h3>Welcome to Saidatela</h3>
            <p>Start by adding your first child. You will then register their devices and pair the Saidatela app with a QR code.</p>
            <button class="button button-primary" type="button" @click="adding = true"><Plus :size="17" /> Add your first child</button>
        </div>
        <div v-else class="grid grid-2">
            <ChildCard v-for="child in children.list" :key="child.id" :child="child" />
        </div>

        <OverlayDialog v-if="adding" title="Add a child" @close="adding = false">
            <form class="stack" @submit.prevent="addChild">
                <label class="field">Name <input v-model="form.name" class="input" type="text" required maxlength="60" placeholder="Lucas" /></label>
                <div class="field">
                    Color
                    <div class="chips">
                        <button
                            v-for="color in colors"
                            :key="color"
                            type="button"
                            class="avatar"
                            :style="{background: color, width: '34px', height: '34px', outline: form.color === color ? '3px solid var(--ink)' : 'none'}"
                            :aria-label="color"
                            @click="form.color = color"
                        />
                    </div>
                </div>
                <p class="muted" style="font-size: 0.88rem">New children start with a {{ formatLimit(defaults.dailyLimitMinutes) }} daily limit from {{ defaults.window.start }} to {{ defaults.window.end }}. You can adjust everything afterwards.</p>
                <p v-if="error" class="alert alert-error">{{ error }}</p>
                <div class="form-actions">
                    <button class="button button-primary" type="submit" :disabled="busy">Create</button>
                    <button class="button" type="button" @click="adding = false">Cancel</button>
                </div>
            </form>
        </OverlayDialog>
    </div>
</template>
