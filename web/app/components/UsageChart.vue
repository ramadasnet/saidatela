<script setup lang="ts">
// Bar chart of daily usage versus the limit for the last days.
import type {UsageDaySummary} from "~~/shared/types/api"

const props = defineProps<{days: UsageDaySummary[]}>()
const {t, limit} = useI18n()

const maxSeconds = computed(() => Math.max(3600, ...props.days.map((day) => Math.max(day.usedSeconds, (day.dailyLimitMinutes ?? 0) * 60))))

// Bar height in pixels, relative to the 132px tall bar area.
function height(day: UsageDaySummary): string {
    return `${Math.max(2, Math.round((day.usedSeconds / maxSeconds.value) * 132))}px`
}

function over(day: UsageDaySummary): boolean {
    return day.dailyLimitMinutes !== null && day.usedSeconds > (day.dailyLimitMinutes + day.extraMinutes) * 60
}
</script>

<template>
    <div>
        <div class="usage-bars" role="img" :aria-label="t('dashboard.usageChart.label', {count: days.length})">
            <div v-for="(day, index) in days" :key="day.date" :class="{today: index === days.length - 1}" :title="t('dashboard.usageChart.dayTitle', {date: day.date, used: formatDuration(day.usedSeconds), limit: limit(day.dailyLimitMinutes)})">
                <div class="bar-area"><span :class="{over: over(day), zero: !day.usedSeconds}" :style="{height: height(day)}" /></div>
                <small>{{ day.date.slice(8) }}</small>
            </div>
        </div>
        <div class="usage-legend">
            <span><i /> {{ t("dashboard.usageChart.within") }}</span>
            <span><i class="over" /> {{ t("dashboard.usageChart.over") }}</span>
        </div>
    </div>
</template>
