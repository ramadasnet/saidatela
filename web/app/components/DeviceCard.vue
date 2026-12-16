<script setup lang="ts">
// Manage one device: pairing, protection, codes, rename and removal. Locate opens the map, which asks the device.
import {KeyRound, Laptop, Lock, LockOpen, MapPin, Pencil, QrCode, ShieldCheck, Smartphone, Tablet, Trash2} from "lucide-vue-next"
import {privateDnsRecommendation, privateDnsUnsupported} from "~~/shared/next-dns"
import type {DeviceSummary} from "~~/shared/types/api"
import type {NextDnsConfig} from "~~/shared/types/domain"

const props = defineProps<{device: DeviceSummary; nextDns?: NextDnsConfig | null}>()
const emit = defineEmits<{changed: []}>()
const {t, timeAgo, dateTime} = useI18n()
const {confirm} = useConfirm()
const {busy, error, success, run} = useApiAction()

const pairing = ref(props.device.pairing)
const unlockCode = ref<{code: string; expiresAt: string} | null>(null)
const renaming = ref(false)
const name = ref(props.device.name)
const privateDnsHostname = computed(() => privateDnsRecommendation(props.device, props.nextDns))
const nextDnsUnsupported = computed(() => privateDnsUnsupported(props.device, props.nextDns))

async function showPairing() {
    const updated = await run(() => $fetch<DeviceSummary>(`/api/devices/${props.device.id}/pairing-code`, {method: "POST"}))
    pairing.value = updated?.pairing
}

async function showUnlockCode() {
    unlockCode.value = (await run(() => $fetch<{code: string; expiresAt: string}>(`/api/devices/${props.device.id}/unlock-code`, {method: "POST"}))) ?? null
}

async function reactivate() {
    const updated = await run(() => $fetch<DeviceSummary>(`/api/devices/${props.device.id}/reactivate`, {method: "POST"}), t("dashboard.devices.resumed"))
    if (updated) {
        emit("changed")
    }
}

async function toggleForceBlock(blocked: boolean) {
    const updated = await run(() => $fetch<DeviceSummary>(`/api/devices/${props.device.id}/force-block`, {method: "POST", body: {blocked}}), t(blocked ? "dashboard.devices.blockedNotice" : "dashboard.devices.unblockedNotice"))
    if (updated) {
        emit("changed")
    }
}

async function rename() {
    const updated = await run(() => $fetch<DeviceSummary>(`/api/devices/${props.device.id}`, {method: "PATCH", body: {name: name.value}}), t("dashboard.devices.renamed"))
    if (updated) {
        renaming.value = false
        emit("changed")
    }
}

async function remove() {
    if (!(await confirm({title: t("dashboard.devices.remove"), message: t("dashboard.devices.removeConfirm", {name: props.device.name}), danger: true}))) {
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
    <article class="card device-card" :class="{'device-card-blocked': device.forceBlocked && device.protection.active}">
        <div class="device-head">
            <span class="icon-chip">
                <Laptop v-if="device.platform === 'windows' || device.platform === 'macos'" :size="20" />
                <Tablet v-else-if="device.model?.toLowerCase().includes('pad') || device.model?.toLowerCase().includes('tab')" :size="20" />
                <Smartphone v-else :size="20" />
            </span>
            <div class="device-identity">
                <form v-if="renaming" class="row" style="gap: 6px" @submit.prevent="rename">
                    <input v-model="name" class="input compact" type="text" required maxlength="60" :aria-label="t('dashboard.devices.name')" />
                    <button class="button button-small button-primary" type="submit" :disabled="busy || !name.trim() || name.trim() === device.name">{{ t("dashboard.actions.save") }}</button>
                    <button class="button button-small" type="button" @click="renaming = false">{{ t("dashboard.actions.cancel") }}</button>
                </form>
                <h3 v-else style="margin: 0">
                    <span class="device-name" :title="device.name">{{ device.name }}</span>
                    <span class="badge badge-gray">{{ t(`dashboard.devices.${device.platform}`) }}</span>
                    <button class="icon-button" type="button" :title="t('dashboard.devices.rename')" :aria-label="t('dashboard.devices.renameLabel')" @click="renaming = true"><Pencil :size="13" /></button>
                </h3>
            </div>
            <span v-if="device.status === 'pending'" class="badge badge-sun">{{ t("dashboard.devices.waitingPairing") }}</span>
            <span v-else-if="!device.protection.active" class="badge badge-coral">{{ t("dashboard.devices.paused") }}</span>
            <span v-else-if="device.forceBlocked" class="badge badge-coral"><Lock :size="13" /> {{ t("dashboard.devices.forceBlocked") }}</span>
            <span v-else-if="device.lastHeartbeat?.missingPermissions?.length" class="badge badge-sun">{{ t("dashboard.devices.limitedProtection") }}</span>
            <span v-else class="badge badge-teal"><ShieldCheck :size="13" /> {{ t("dashboard.devices.protected") }}</span>
        </div>

        <dl v-if="device.status === 'active'" class="device-facts">
            <div>
                <dt>{{ t("dashboard.devices.status") }}</dt>
                <dd><span class="dot" :class="{online: device.online}" /> {{ t(device.online ? "dashboard.devices.online" : "dashboard.devices.offline") }}</dd>
            </div>
            <div>
                <dt>{{ t("dashboard.devices.lastSeen") }}</dt>
                <dd>{{ timeAgo(device.lastSeenAt) }}</dd>
            </div>
            <div v-if="device.lastHeartbeat?.batteryLevel !== undefined">
                <dt>{{ t("dashboard.devices.battery") }}</dt>
                <dd>{{ device.lastHeartbeat.batteryLevel }}%</dd>
            </div>
            <div v-if="device.lastHeartbeat?.network?.ssid">
                <dt>{{ t("dashboard.devices.wifi") }}</dt>
                <dd :title="device.lastHeartbeat.network.ssid">{{ device.lastHeartbeat.network.ssid }}</dd>
            </div>
            <div v-if="device.lastHeartbeat?.vpn?.active">
                <dt>{{ t("dashboard.devices.vpn") }}</dt>
                <dd>
                    <span class="badge badge-sun">{{ device.lastHeartbeat.vpn.name || t("dashboard.devices.vpnActive") }}</span>
                </dd>
            </div>
            <div>
                <dt>{{ t("dashboard.devices.apps") }}</dt>
                <dd>{{ device.appsCount }}</dd>
            </div>
            <div v-if="device.appVersion">
                <dt>{{ t("dashboard.devices.appVersion") }}</dt>
                <dd>{{ device.appVersion }}</dd>
            </div>
        </dl>
        <p v-if="device.forceBlocked && device.protection.active" class="alert alert-error device-blocked-banner">
            <Lock :size="15" />
            <span>{{ device.forceBlockedUntil ? t("dashboard.devices.forceBlockedUntil", {time: dateTime(device.forceBlockedUntil)}) : t("dashboard.devices.forceBlockedManual") }}</span>
        </p>
        <p v-if="device.allowAllAppsUntil" class="alert alert-info">
            {{ t("dashboard.devices.allowAllUntil", {time: dateTime(device.allowAllAppsUntil)}) }}
        </p>
        <p v-if="!device.protection.active" class="alert alert-warn">
            {{ t("dashboard.devices.pausedCode", {ago: timeAgo(device.protection.disabledAt)}) }}
            {{ device.protection.reactivateAt ? t("dashboard.devices.resumesAt", {time: dateTime(device.protection.reactivateAt)}) : t("dashboard.devices.noAutoResume") }}
        </p>
        <div v-if="device.status === 'active' && device.lastHeartbeat?.missingPermissions?.length" class="alert alert-warn device-permissions">
            <strong>{{ t("dashboard.devices.missingPermissions") }}</strong>
            <ul>
                <li v-for="permission in device.lastHeartbeat.missingPermissions" :key="permission">
                    <LinkedText :text="t(`dashboard.devices.permissions.${permission === 'location' && device.platform === 'windows' ? 'location_windows' : permission}`)" />
                </li>
            </ul>
            <span>{{ t("dashboard.devices.missingPermissionsHint") }}</span>
        </div>
        <div v-if="privateDnsHostname" class="alert alert-info device-permissions">
            <div>
                <strong>{{ t("dashboard.devices.privateDnsTitle") }}</strong>
            </div>
            <span>{{ t("dashboard.devices.privateDnsDescription") }}</span>
            <ol>
                <li>{{ t("dashboard.devices.privateDnsOpenSettings") }}</li>
                <li>{{ t("dashboard.devices.privateDnsChooseProvider") }}</li>
                <li>{{ t("dashboard.devices.privateDnsSaveHostname") }}</li>
            </ol>
            <CopyCode :code="privateDnsHostname" text />
        </div>
        <p v-else-if="nextDnsUnsupported" class="alert alert-warn">{{ t("dashboard.devices.privateDnsUnsupported") }}</p>

        <div v-if="pairing && device.status === 'pending'" class="qr-box">
            <img :src="pairing.qr" :alt="t('dashboard.devices.qrAlt')" />
            <CopyCode :code="pairing.code" />
            <p class="muted" style="margin: 0; font-size: 0.85rem">{{ t("dashboard.devices.pairingHint", {time: dateTime(pairing.expiresAt)}) }}</p>
        </div>

        <div v-if="unlockCode" class="qr-box">
            <CopyCode :code="unlockCode.code" />
            <p class="muted" style="margin: 0; font-size: 0.85rem">{{ t("dashboard.devices.pauseHint", {time: dateTime(unlockCode.expiresAt)}) }}</p>
        </div>

        <p v-if="success" class="alert alert-success">{{ success }}</p>
        <p v-if="error" class="alert alert-error">{{ error }}</p>

        <div class="device-actions">
            <button v-if="device.status === 'pending'" class="button button-small button-primary" type="button" :disabled="busy" @click="showPairing">
                <QrCode :size="15" /> {{ t(pairing ? "dashboard.devices.newPairingCode" : "dashboard.devices.showPairingCode") }}
            </button>
            <template v-else>
                <button v-if="!device.protection.active" class="button button-small button-teal" type="button" :disabled="busy" @click="reactivate"><ShieldCheck :size="15" /> {{ t("dashboard.devices.resume") }}</button>
                <button v-if="device.forceBlocked" class="button button-small button-teal" type="button" :disabled="busy" @click="toggleForceBlock(false)"><LockOpen :size="15" /> {{ t("dashboard.devices.unblock") }}</button>
                <button v-else class="button button-small button-danger" type="button" :disabled="busy" @click="toggleForceBlock(true)"><Lock :size="15" /> {{ t("dashboard.devices.forceBlock") }}</button>
                <NuxtLink class="button button-small" :to="{path: '/dashboard/map', query: {locate: device.id}}"><MapPin :size="15" /> {{ t("dashboard.actions.locate") }}</NuxtLink>
                <button class="button button-small" type="button" :disabled="busy" @click="showUnlockCode"><KeyRound :size="15" /> {{ t("dashboard.devices.pauseCode") }}</button>
            </template>
            <button class="button button-small button-danger" type="button" :disabled="busy" @click="remove"><Trash2 :size="15" /> {{ t("dashboard.actions.remove") }}</button>
        </div>
    </article>
</template>

<style scoped>
.device-identity {
    flex: 1 1 190px;
    min-width: 0;
}
.device-card .device-head {
    align-items: center;
    flex-wrap: wrap;
}
.device-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.device-identity .badge,
.device-identity .icon-button {
    flex-shrink: 0;
}
</style>
