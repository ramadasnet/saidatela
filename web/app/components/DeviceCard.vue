<script setup lang="ts">
// Manage one device: pairing, protection, location, codes, rename and removal.
import {KeyRound, MapPin, Pencil, QrCode, ShieldCheck, Smartphone, Trash2} from "lucide-vue-next"
import type {DeviceSummary} from "~~/shared/types/api"

const props = defineProps<{device: DeviceSummary}>()
const emit = defineEmits<{changed: []}>()
const {busy, error, success, run} = useApiAction()

const pairing = ref(props.device.pairing)
const deactivation = ref<{code: string; expiresAt: string} | null>(null)
const renaming = ref(false)
const name = ref(props.device.name)

async function showPairing() {
    const updated = await run(() => $fetch<DeviceSummary>(`/api/devices/${props.device.id}/pairing-code`, {method: "POST"}))
    pairing.value = updated?.pairing
}

async function locate() {
    const updated = await run(() => $fetch<DeviceSummary>(`/api/devices/${props.device.id}/locate`, {method: "POST"}), "Location requested. The map updates when the device answers.")
    if (updated) {
        emit("changed")
    }
}

async function createDeactivationCode() {
    deactivation.value = (await run(() => $fetch<{code: string; expiresAt: string}>(`/api/devices/${props.device.id}/deactivation-code`, {method: "POST"}))) ?? null
}

async function reactivate() {
    const updated = await run(() => $fetch<DeviceSummary>(`/api/devices/${props.device.id}/reactivate`, {method: "POST"}), "Protection resumed.")
    if (updated) {
        emit("changed")
    }
}

async function rename() {
    const updated = await run(() => $fetch<DeviceSummary>(`/api/devices/${props.device.id}`, {method: "PATCH", body: {name: name.value}}), "Device renamed.")
    if (updated) {
        renaming.value = false
        emit("changed")
    }
}

async function remove() {
    if (!confirm(`Remove ${props.device.name}? The app will unlink itself and stop protecting the device.`)) {
        return
    }
    const url: string = `/api/devices/${props.device.id}`
    const result = await run(() => $fetch<{ok: boolean}>(url, {method: "DELETE"}))
    if (result) {
        emit("changed")
    }
}
</script>

<template>
    <article class="card device-card">
        <div class="device-head">
            <Smartphone :size="26" />
            <div style="flex: 1">
                <form v-if="renaming" class="row" @submit.prevent="rename">
                    <input v-model="name" class="input compact" type="text" required maxlength="60" />
                    <button class="button button-small button-primary" type="submit" :disabled="busy">Save</button>
                    <button class="button button-small" type="button" @click="renaming = false">Cancel</button>
                </form>
                <h3 v-else style="margin: 0">
                    {{ device.name }}
                    <button class="icon-button" type="button" style="width: 28px; height: 28px; margin-left: 6px" title="Rename" aria-label="Rename device" @click="renaming = true"><Pencil :size="13" /></button>
                </h3>
                <div class="device-meta">
                    <span class="badge badge-gray">{{ device.platform }}</span>
                    <span v-if="device.model">{{ device.model }}</span>
                    <span v-if="device.osVersion">OS {{ device.osVersion }}</span>
                    <span v-if="device.appVersion">App {{ device.appVersion }}</span>
                </div>
            </div>
            <span v-if="device.status === 'pending'" class="badge badge-sun">Waiting for pairing</span>
            <span v-else-if="!device.protection.active" class="badge badge-coral">Protection paused</span>
            <span v-else class="badge badge-teal"><ShieldCheck :size="13" /> Protected</span>
        </div>

        <div v-if="device.status === 'active'" class="device-meta">
            <span><span class="dot" :class="{online: device.online}" /> {{ device.online ? "Online" : "Offline" }} · last seen {{ timeAgo(device.lastSeenAt) }}</span>
            <span v-if="device.lastHeartbeat?.batteryLevel !== undefined">Battery {{ device.lastHeartbeat.batteryLevel }}%</span>
            <span v-if="device.lastHeartbeat?.network?.ssid">Wi-Fi {{ device.lastHeartbeat.network.ssid }}</span>
            <span v-if="device.lastHeartbeat?.vpn?.active" class="badge badge-sun">VPN {{ device.lastHeartbeat.vpn.name || "" }}</span>
            <span>{{ device.pinConfigured ? "Offline PIN set" : "No offline PIN" }}</span>
            <span>{{ device.appsCount }} apps</span>
        </div>
        <p v-if="device.allowAllAppsUntil" class="alert alert-info" style="margin: 0">
            All apps are allowed on this device until {{ formatDateTime(device.allowAllAppsUntil) }}. Settings stays blocked. Daily screen time and allowed hours still apply, and the other rules return when this time passes, even if the device is
            offline.
        </p>
        <p v-if="!device.protection.active" class="alert alert-warn" style="margin: 0">
            Paused with {{ device.protection.disabledBy === "pin" ? "the offline PIN" : "an online code" }} {{ timeAgo(device.protection.disabledAt) }}.
            <template v-if="device.protection.reactivateAt">Resumes automatically at {{ formatDateTime(device.protection.reactivateAt) }}.</template>
            <template v-else>It will not resume on its own.</template>
        </p>

        <div v-if="pairing && device.status === 'pending'" class="qr-box">
            <img :src="pairing.qr" alt="Pairing QR code" />
            <span class="pair-code">{{ pairing.code }}</span>
            <p class="muted" style="margin: 0; font-size: 0.85rem">Open the Saidatela app on the device and scan the code or type it. Valid until {{ formatDateTime(pairing.expiresAt) }}.</p>
        </div>

        <div v-if="deactivation" class="qr-box">
            <span class="pair-code">{{ deactivation.code }}</span>
            <p class="muted" style="margin: 0; font-size: 0.85rem">Enter this code in the blocked screen of the device to pause protection. Valid until {{ formatDateTime(deactivation.expiresAt) }}.</p>
        </div>

        <div class="row">
            <button v-if="device.status === 'pending'" class="button button-small button-primary" type="button" :disabled="busy" @click="showPairing"><QrCode :size="15" /> {{ pairing ? "New pairing code" : "Show pairing code" }}</button>
            <template v-else>
                <button class="button button-small" type="button" :disabled="busy" @click="locate"><MapPin :size="15" /> Locate</button>
                <button class="button button-small" type="button" :disabled="busy" @click="createDeactivationCode"><KeyRound :size="15" /> Deactivation code</button>
                <button v-if="!device.protection.active" class="button button-small button-teal" type="button" :disabled="busy" @click="reactivate"><ShieldCheck :size="15" /> Resume protection</button>
            </template>
            <button class="button button-small button-danger" type="button" :disabled="busy" @click="remove"><Trash2 :size="15" /> Remove</button>
        </div>
        <p v-if="success" class="alert alert-success" style="margin: 0">{{ success }}</p>
        <p v-if="error" class="alert alert-error" style="margin: 0">{{ error }}</p>
    </article>
</template>
