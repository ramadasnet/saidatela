<script setup lang="ts">
// Overview card for one child: time budget, devices and quick extra time.
import {ArrowRight, EyeOff, Lock, LockOpen, Smartphone, Tablet} from "lucide-vue-next"
import type {ChildSummary, DeviceSummary} from "~~/shared/types/api"

defineProps<{child: ChildSummary}>()
const {t, timeAgo, dateTime} = useI18n()
const children = useChildrenStore()
const {busy, error, run} = useApiAction()

async function toggleForceBlock(device: DeviceSummary) {
    const updated = await run(() => $fetch<DeviceSummary>(`/api/devices/${device.id}/force-block`, {method: "POST", body: {blocked: !device.forceBlocked}}))
    if (updated) {
        await children.load(true)
    }
}
</script>

<template>
    <article class="card child-card">
        <div class="child-head">
            <ChildAvatar :name="child.name" :color="child.color" />
            <div>
                <h3 class="child-name-row">
                    {{ child.name }}
                    <span v-if="child.config.privacyMode" class="privacy-icon" :title="t('dashboard.privacy.enabled')" :aria-label="t('dashboard.privacy.enabled')"><EyeOff :size="15" /></span>
                </h3>
                <small>{{ t("dashboard.deviceCount", {count: child.devices.length}) }}</small>
            </div>
            <NuxtLink class="button button-small" :to="`/dashboard/children/${child.id}`">{{ t("dashboard.childCard.manage") }} <ArrowRight class="arrow" :size="15" /></NuxtLink>
        </div>
        <TimeBudget :today="child.today" />
        <ul v-if="child.devices.length" class="child-devices">
            <li v-for="device in child.devices" :key="device.id" :class="{'is-force-blocked': device.forceBlocked && device.protection.active}">
                <Tablet v-if="device.model?.toLowerCase().includes('pad') || device.model?.toLowerCase().includes('tab')" :size="16" />
                <Smartphone v-else :size="16" />
                <span>{{ device.name }}</span>
                <span v-if="device.status === 'pending'" class="badge badge-sun">{{ t("dashboard.childCard.notPaired") }}</span>
                <span v-else-if="!device.protection.active" class="badge badge-coral">{{ t("dashboard.childCard.paused") }}</span>
                <span v-else-if="device.forceBlocked" class="badge badge-coral" :title="device.forceBlockedUntil ? t('dashboard.devices.forceBlockedUntil', {time: dateTime(device.forceBlockedUntil)}) : t('dashboard.devices.forceBlockedManual')">
                    <Lock :size="12" /> {{ t("dashboard.childCard.forceBlocked") }}
                </span>
                <span v-else class="muted" style="font-size: 0.8rem">{{ device.online ? t("dashboard.childCard.online") : timeAgo(device.lastSeenAt) }}</span>
                <button
                    v-if="device.status === 'active'"
                    class="icon-button device-lock-btn"
                    :class="{'is-blocked': device.forceBlocked}"
                    type="button"
                    :disabled="busy || (!device.forceBlocked && device.protection.active && Boolean(child.today.blockedUntil))"
                    :title="t(device.forceBlocked ? 'dashboard.devices.unblock' : 'dashboard.devices.forceBlock')"
                    :aria-label="t(device.forceBlocked ? 'dashboard.devices.unblock' : 'dashboard.devices.forceBlock')"
                    @click="toggleForceBlock(device)"
                >
                    <LockOpen v-if="device.forceBlocked" :size="14" />
                    <Lock v-else :size="14" />
                </button>
                <span class="dot" :class="{online: device.online}" :title="t(device.online ? 'dashboard.childCard.online' : 'dashboard.childCard.offline')" />
            </li>
        </ul>
        <p v-else class="muted" style="margin: 0; font-size: 0.9rem">{{ t("dashboard.childCard.noDevices", {name: child.name}) }}</p>
        <p v-if="error" class="alert alert-error" style="margin: 0">{{ error }}</p>
        <div class="extra">
            <span class="label">{{ t("dashboard.childCard.extraToday") }}</span>
            <ExtraTimeButtons :child="child" />
        </div>
    </article>
</template>
