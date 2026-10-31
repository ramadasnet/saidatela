<script setup lang="ts">
// Progress bar with today's used vs. allowed screen time for a child.
import type {ChildSummary} from "~~/shared/types/api"

const props = defineProps<{today: ChildSummary["today"]}>()

const totalSeconds = computed(() => (props.today.dailyLimitMinutes === null ? null : (props.today.dailyLimitMinutes + props.today.extraMinutes) * 60))
const percent = computed(() => (totalSeconds.value ? Math.min(100, Math.round((props.today.usedSeconds / totalSeconds.value) * 100)) : 0))
// Share of the bar granted as extra time today, drawn as a hatched tail.
const extraPercent = computed(() => (totalSeconds.value && props.today.extraMinutes ? Math.min(100, (props.today.extraMinutes * 60 * 100) / totalSeconds.value) : 0))
const over = computed(() => props.today.remainingSeconds !== null && props.today.remainingSeconds <= 0)
const warn = computed(() => props.today.remainingSeconds !== null && props.today.remainingSeconds < 15 * 60)
</script>

<template>
    <div class="time-ring">
        <div class="time-head">
            <span v-if="today.remainingSeconds === null" class="time-left">Unlimited</span>
            <span v-else-if="over" class="time-left">Time's up</span>
            <span v-else class="time-left">{{ formatDuration(today.remainingSeconds) }}<small>left</small></span>
            <span class="time-used">
                {{ formatDuration(today.usedSeconds) }} used<template v-if="totalSeconds !== null"> of {{ formatDuration(totalSeconds) }}</template>
            </span>
        </div>
        <div class="progress" :class="{warn, over}" role="progressbar" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100" aria-label="Screen time used today">
            <i v-if="extraPercent" class="extra-span" :style="{width: `${extraPercent}%`}" />
            <span :style="{width: `${percent}%`}" />
        </div>
        <div class="time-foot">
            <span v-if="today.window"
                >Allowed <span class="num">{{ today.window.start }} – {{ today.window.end }}</span></span
            >
            <span v-else>Any time of day</span>
            <span class="row" style="gap: 6px">
                <span v-if="today.extraMinutes" class="badge badge-teal num">+{{ today.extraMinutes }} min extra</span>
                <span v-if="today.holiday" class="badge badge-sun">Holiday mode</span>
            </span>
        </div>
    </div>
</template>
