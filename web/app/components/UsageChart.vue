<script setup lang="ts">
// Bar chart of daily usage versus the limit for the last days.
import type {UsageDaySummary} from "~~/shared/types/api"

const props = defineProps<{days: UsageDaySummary[]}>()

const maxSeconds = computed(() => Math.max(3600, ...props.days.map((day) => Math.max(day.usedSeconds, (day.dailyLimitMinutes ?? 0) * 60))))

// Bar height in pixels, relative to the 110px tall bar area.
function height(day: UsageDaySummary): string {
    return `${Math.max(2, Math.round((day.usedSeconds / maxSeconds.value) * 110))}px`
}

function over(day: UsageDaySummary): boolean {
    return day.dailyLimitMinutes !== null && day.usedSeconds > (day.dailyLimitMinutes + day.extraMinutes) * 60
}
</script>

<template>
    <div class="usage-bars" role="img" aria-label="Daily usage chart">
        <div v-for="day in days" :key="day.date" :title="`${day.date}: ${formatDuration(day.usedSeconds)} used, limit ${formatLimit(day.dailyLimitMinutes)}`">
            <div class="bar-area"><span :class="{over: over(day)}" :style="{height: height(day)}" /></div>
            <small>{{ day.date.slice(8) }}</small>
        </div>
    </div>
</template>
