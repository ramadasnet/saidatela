<script setup lang="ts">
// Overview card for one child: time budget, devices and quick extra time.
import {ArrowRight, Smartphone, Tablet} from "lucide-vue-next"
import type {ChildSummary} from "~~/shared/types/api"

defineProps<{child: ChildSummary}>()
const {t, timeAgo} = useI18n()
</script>

<template>
    <article class="card child-card">
        <div class="child-head">
            <span class="avatar" :style="{background: child.color}">{{ initials(child.name) }}</span>
            <div>
                <h3>{{ child.name }}</h3>
                <small>{{ t("dashboard.deviceCount", {count: child.devices.length}) }}</small>
            </div>
            <NuxtLink class="button button-small" :to="`/dashboard/children/${child.id}`">{{ t("dashboard.childCard.manage") }} <ArrowRight class="arrow" :size="15" /></NuxtLink>
        </div>
        <TimeBudget :today="child.today" />
        <ul v-if="child.devices.length" class="child-devices">
            <li v-for="device in child.devices" :key="device.id">
                <Tablet v-if="device.model?.toLowerCase().includes('pad') || device.model?.toLowerCase().includes('tab')" :size="16" />
                <Smartphone v-else :size="16" />
                <span>{{ device.name }}</span>
                <span v-if="device.status === 'pending'" class="badge badge-sun">{{ t("dashboard.childCard.notPaired") }}</span>
                <span v-else-if="!device.protection.active" class="badge badge-coral">{{ t("dashboard.childCard.paused") }}</span>
                <span v-else class="muted" style="font-size: 0.8rem">{{ device.online ? t("dashboard.childCard.online") : timeAgo(device.lastSeenAt) }}</span>
                <span class="dot" :class="{online: device.online}" :title="t(device.online ? 'dashboard.childCard.online' : 'dashboard.childCard.offline')" />
            </li>
        </ul>
        <p v-else class="muted" style="margin: 0; font-size: 0.9rem">{{ t("dashboard.childCard.noDevices", {name: child.name}) }}</p>
        <div class="extra">
            <span class="label">{{ t("dashboard.childCard.extraToday") }}</span>
            <ExtraTimeButtons :child="child" />
        </div>
    </article>
</template>
