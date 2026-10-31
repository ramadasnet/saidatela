<script setup lang="ts">
// Overview card for one child: time budget, devices and quick extra time.
import {ArrowRight, Smartphone, Tablet} from "lucide-vue-next"
import type {ChildSummary} from "~~/shared/types/api"

defineProps<{child: ChildSummary}>()
</script>

<template>
    <article class="card child-card">
        <div class="child-head">
            <span class="avatar" :style="{background: child.color}">{{ initials(child.name) }}</span>
            <div>
                <h3>{{ child.name }}</h3>
                <small>{{ child.devices.length ? `${child.devices.length} device${child.devices.length === 1 ? "" : "s"}` : "No devices yet" }}</small>
            </div>
            <NuxtLink class="button button-small" :to="`/dashboard/children/${child.id}`">Manage <ArrowRight class="arrow" :size="15" /></NuxtLink>
        </div>
        <TimeBudget :today="child.today" />
        <ul v-if="child.devices.length" class="child-devices">
            <li v-for="device in child.devices" :key="device.id">
                <Tablet v-if="device.model?.toLowerCase().includes('pad') || device.model?.toLowerCase().includes('tab')" :size="16" />
                <Smartphone v-else :size="16" />
                <span>{{ device.name }}</span>
                <span v-if="device.status === 'pending'" class="badge badge-sun">Not paired</span>
                <span v-else-if="!device.protection.active" class="badge badge-coral">Paused</span>
                <span v-else class="muted" style="font-size: 0.8rem">{{ device.online ? "Online" : timeAgo(device.lastSeenAt) }}</span>
                <span class="dot" :class="{online: device.online}" :title="device.online ? 'Online' : 'Offline'" />
            </li>
        </ul>
        <p v-else class="muted" style="margin: 0; font-size: 0.9rem">Add a device from {{ child.name }}'s page to start protecting it.</p>
        <div class="extra">
            <span class="label">Extra time today</span>
            <ExtraTimeButtons :child="child" />
        </div>
    </article>
</template>
