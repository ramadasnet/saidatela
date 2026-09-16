<script setup lang="ts">
// Overview card for one child: time budget, devices and quick extra time.
import {ArrowRight, Smartphone, Tablet} from "lucide-vue-next"
import type {ChildSummary} from "~~/shared/types/api"

defineProps<{child: ChildSummary}>()
</script>

<template>
    <article class="card child-card">
        <div class="row spread">
            <div class="row">
                <span class="avatar" :style="{background: child.color}">{{ initials(child.name) }}</span>
                <div>
                    <h3 style="margin: 0">{{ child.name }}</h3>
                    <span class="muted" style="font-size: 0.85rem">{{ child.devices.length }} device{{ child.devices.length === 1 ? "" : "s" }}</span>
                </div>
            </div>
            <NuxtLink class="button button-small" :to="`/dashboard/children/${child.id}`">Manage <ArrowRight :size="15" /></NuxtLink>
        </div>
        <TimeBudget :today="child.today" />
        <div v-if="child.devices.length" class="chips">
            <span v-for="device in child.devices" :key="device.id" class="chip" style="cursor: default">
                <Tablet v-if="device.model?.toLowerCase().includes('pad') || device.model?.toLowerCase().includes('tab')" :size="14" />
                <Smartphone v-else :size="14" />
                {{ device.name }}
                <span class="dot" :class="{online: device.online}" :title="device.online ? 'Online' : 'Offline'" />
                <span v-if="device.status === 'pending'" class="badge badge-sun">Not paired</span>
                <span v-else-if="!device.protection.active" class="badge badge-coral">Paused</span>
            </span>
        </div>
        <p v-else class="muted" style="margin: 0; font-size: 0.9rem">No devices yet. Add one from the child page to start protecting it.</p>
        <div>
            <p class="eyebrow" style="margin-bottom: 6px">Extra time today</p>
            <ExtraTimeButtons :child="child" />
        </div>
    </article>
</template>
