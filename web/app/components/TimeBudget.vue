<script setup lang="ts">
// Progress bar with today's used vs. allowed screen time for a child.
import type {ChildSummary} from "~~/shared/types/api"

const props = defineProps<{today: ChildSummary["today"]}>()

const totalSeconds = computed(() => (props.today.dailyLimitMinutes === null ? null : (props.today.dailyLimitMinutes + props.today.extraMinutes) * 60))
const percent = computed(() => (totalSeconds.value ? Math.min(100, Math.round((props.today.usedSeconds / totalSeconds.value) * 100)) : 0))
const warn = computed(() => props.today.remainingSeconds !== null && props.today.remainingSeconds < 15 * 60)
</script>

<template>
    <div class="time-ring">
        <div class="row spread">
            <strong v-if="today.remainingSeconds === null">Unlimited today</strong>
            <strong v-else>{{ formatDuration(today.remainingSeconds) }} left</strong>
            <span class="muted" style="font-size: 0.85rem">
                {{ formatDuration(today.usedSeconds) }} used
                <template v-if="totalSeconds !== null"> of {{ formatDuration(totalSeconds) }}</template>
                <template v-if="today.extraMinutes"> (+{{ today.extraMinutes }}m extra)</template>
            </span>
        </div>
        <div class="progress" :class="{warn}" role="progressbar" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100">
            <span :style="{width: `${percent}%`}" />
        </div>
        <div class="row spread muted" style="font-size: 0.82rem">
            <span v-if="today.window">Allowed {{ today.window.start }} – {{ today.window.end }}</span>
            <span v-else>No time of day restriction</span>
            <span v-if="today.holiday" class="badge badge-sun">Holiday mode</span>
        </div>
    </div>
</template>
