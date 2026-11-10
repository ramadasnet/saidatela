<script setup lang="ts">
// Map with the last known position of every device, plus location request buttons.
import {MapPin} from "lucide-vue-next"
import type {DeviceSummary} from "~~/shared/types/api"

definePageMeta({layout: "dashboard", middleware: "auth"})
const {t, timeAgo} = useI18n()
useSeoMeta({title: () => t("dashboard.map.title")})

const children = useChildrenStore()
const route = useRoute()
const router = useRouter()
const {data: devices, refresh} = await useFetch<DeviceSummary[]>("/api/devices", {default: () => []})
const {busy, error, success, run} = useApiAction()

const colors = computed(() => Object.fromEntries(children.list.map((child) => [child.id, child.color])))
const names = computed(() => Object.fromEntries(children.list.map((child) => [child.id, child.name])))
const active = computed(() => (devices.value ?? []).filter((device) => device.status === "active"))

async function locate(device: DeviceSummary) {
    await run(() => api(`/api/devices/${device.id}/locate`, {method: "POST"}), t("dashboard.map.asked", {name: device.name}))
    await refresh()
}

async function locateAll() {
    await run(() => Promise.all(active.value.map((device) => api(`/api/devices/${device.id}/locate`, {method: "POST"}))), t("dashboard.map.askedAll"))
    await refresh()
}

// The confirmation floats over the map and fades out on its own.
let successTimer: ReturnType<typeof setTimeout> | undefined
watch(success, (message) => {
    clearTimeout(successTimer)
    if (message) {
        successTimer = setTimeout(() => (success.value = ""), 4_000)
    }
})

// Poll for answers while the page is open.
let timer: ReturnType<typeof setInterval> | undefined
onMounted(async () => {
    timer = setInterval(refresh, 15_000)
    // Locate pressed on a device card: ask that device once, then drop the query so a reload does not ask again.
    const requested = route.query.locate
    if (typeof requested === "string") {
        const query = {...route.query}
        delete query.locate
        await router.replace({query})
        const device = active.value.find((entry) => entry.id === requested)
        if (device) {
            await locate(device)
        }
    }
})
onBeforeUnmount(() => {
    clearInterval(timer)
    clearTimeout(successTimer)
})
</script>

<template>
    <div>
        <div class="page-heading row spread">
            <div>
                <p class="eyebrow">{{ t("dashboard.map.eyebrow") }}</p>
                <h2>{{ t("dashboard.map.heading") }}</h2>
            </div>
            <button class="button button-primary" type="button" :disabled="busy || !active.length" @click="locateAll"><MapPin :size="17" /> {{ t("dashboard.map.locateAll") }}</button>
        </div>
        <div class="map-stage">
            <DeviceMap :devices="active" :colors="colors" :names="names" />
            <div class="map-toasts" aria-live="polite">
                <Transition name="toast">
                    <p v-if="success" class="alert alert-success">{{ success }}</p>
                </Transition>
                <Transition name="toast">
                    <p v-if="error" class="alert alert-error">{{ error }}</p>
                </Transition>
            </div>
        </div>
        <div class="map-legend">
            <div v-for="device in active" :key="device.id" class="legend-item">
                <ChildAvatar :name="names[device.childId] || device.name" :color="colors[device.childId]" :style="{width: '30px', height: '30px', fontSize: '0.7rem'}" />
                <div>
                    <strong>{{ device.name }}</strong>
                    <small>{{ device.lastLocation ? t("dashboard.map.located", {ago: timeAgo(device.lastLocation.at)}) : t("dashboard.map.noLocation") }}</small>
                </div>
                <button class="button button-small" type="button" :disabled="busy" @click="locate(device)"><MapPin :size="14" /> {{ t("dashboard.actions.locate") }}</button>
            </div>
            <p v-if="!active.length" class="muted">{{ t("dashboard.map.empty") }}</p>
        </div>
    </div>
</template>
