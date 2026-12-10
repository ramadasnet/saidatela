<script setup lang="ts">
// Family wide timeline: pick a child and optionally a device.
import type {TimelineEvent} from "~~/shared/types/api"

definePageMeta({layout: "dashboard", middleware: "auth"})
const {t} = useI18n()
useSeoMeta({title: () => t("dashboard.timeline.title")})

const children = useChildrenStore()
const childId = ref(children.list[0]?.id ?? "")
const deviceId = ref("")
watch(childId, () => (deviceId.value = ""))

const child = computed(() => children.byId(childId.value))
const {data: events} = await useFetch<TimelineEvent[]>(() => (childId.value ? `/api/children/${childId.value}/events?limit=100${deviceId.value ? `&deviceId=${deviceId.value}` : ""}` : ""), {
    default: () => [],
    server: false,
    lazy: true,
    immediate: Boolean(childId.value)
})
</script>

<template>
    <div>
        <div class="page-heading">
            <p class="eyebrow">{{ t("dashboard.timeline.eyebrow") }}</p>
            <h2>{{ t("dashboard.timeline.title") }}</h2>
        </div>
        <div v-if="!children.list.length" class="empty">{{ t("dashboard.timeline.noChildren") }}</div>
        <div v-else class="card">
            <div class="card-header">
                <div class="row">
                    <select v-model="childId" class="select" style="width: auto" :aria-label="t('dashboard.timeline.child')">
                        <option v-for="entry in children.list" :key="entry.id" :value="entry.id">{{ entry.name }}</option>
                    </select>
                    <select v-model="deviceId" class="select" style="width: auto" :aria-label="t('dashboard.fields.device')">
                        <option value="">{{ t("dashboard.fields.allDevices") }}</option>
                        <option v-for="device in child?.devices ?? []" :key="device.id" :value="device.id">{{ device.name }}</option>
                    </select>
                </div>
            </div>
            <TimelineList :events="events ?? []" :privacy-mode="child?.config.privacyMode" />
        </div>
    </div>
</template>
