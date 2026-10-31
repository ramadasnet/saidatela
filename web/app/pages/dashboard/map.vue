<script setup lang="ts">
// Map with the last known position of every device, plus location request buttons.
import {MapPin} from "lucide-vue-next"
import type {DeviceSummary} from "~~/shared/types/api"

definePageMeta({layout: "dashboard", middleware: "auth"})
useSeoMeta({title: "Map"})

const children = useChildrenStore()
const {data: devices, refresh} = await useFetch<DeviceSummary[]>("/api/devices", {default: () => []})
const {busy, error, success, run} = useApiAction()

const colors = computed(() => Object.fromEntries(children.list.map((child) => [child.id, child.color])))
const names = computed(() => Object.fromEntries(children.list.map((child) => [child.id, child.name])))
const active = computed(() => (devices.value ?? []).filter((device) => device.status === "active"))

async function locate(device: DeviceSummary) {
    await run(() => api(`/api/devices/${device.id}/locate`, {method: "POST"}), `Asked ${device.name} for its location.`)
    await refresh()
}

async function locateAll() {
    await run(() => Promise.all(active.value.map((device) => api(`/api/devices/${device.id}/locate`, {method: "POST"}))), "Asked every device for its location.")
    await refresh()
}

// Poll for answers while the page is open.
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
    timer = setInterval(refresh, 15_000)
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
    <div>
        <div class="page-heading row spread">
            <div>
                <p class="eyebrow">Where are they?</p>
                <h2>Device map</h2>
            </div>
            <button class="button button-primary" type="button" :disabled="busy || !active.length" @click="locateAll"><MapPin :size="17" /> Locate all devices</button>
        </div>
        <p v-if="success" class="alert alert-success" style="margin-bottom: 14px">{{ success }}</p>
        <p v-if="error" class="alert alert-error" style="margin-bottom: 14px">{{ error }}</p>
        <DeviceMap :devices="active" :colors="colors" :names="names" />
        <div class="map-legend">
            <div v-for="device in active" :key="device.id" class="legend-item">
                <span class="avatar" :style="{background: colors[device.childId], width: '30px', height: '30px', fontSize: '0.7rem'}">{{ initials(names[device.childId] || device.name) }}</span>
                <div>
                    <strong>{{ device.name }}</strong>
                    <small>{{ device.lastLocation ? `Located ${timeAgo(device.lastLocation.at)}` : "No location yet" }}</small>
                </div>
                <button class="button button-small" type="button" :disabled="busy" @click="locate(device)"><MapPin :size="14" /> Locate</button>
            </div>
            <p v-if="!active.length" class="muted">Pair a device first to see it on the map.</p>
        </div>
    </div>
</template>
