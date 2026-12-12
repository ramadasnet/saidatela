<script setup lang="ts">
// Progress bar with today's used vs. allowed screen time for a child.
import type {ChildSummary} from "~~/shared/types/api"

const props = defineProps<{today: ChildSummary["today"]}>()
const {t, locale} = useI18n()

const totalSeconds = computed(() => (props.today.dailyLimitMinutes === null ? null : (props.today.dailyLimitMinutes + props.today.extraMinutes) * 60))
const percent = computed(() => (totalSeconds.value ? Math.min(100, Math.round((props.today.usedSeconds / totalSeconds.value) * 100)) : 0))
// Share of the bar granted as extra time today, drawn as a hatched tail.
const extraPercent = computed(() => (totalSeconds.value && props.today.extraMinutes ? Math.min(100, (props.today.extraMinutes * 60 * 100) / totalSeconds.value) : 0))
const over = computed(() => props.today.remainingSeconds !== null && props.today.remainingSeconds <= 0)
const warn = computed(() => props.today.remainingSeconds !== null && props.today.remainingSeconds < 15 * 60)
const blockedUntil = computed(() => {
    const reopening = props.today.blockedUntil
    if (!reopening) {
        return ""
    }
    if (reopening.date === props.today.date) {
        return t("dashboard.timeBudget.blockedUntil", {time: reopening.time})
    }
    const date = new Date(`${reopening.date}T12:00:00Z`).toLocaleDateString(locale.value, {weekday: "short", day: "numeric", month: "short", timeZone: "UTC"})
    return t("dashboard.timeBudget.blockedUntilOn", {time: reopening.time, date})
})
</script>

<template>
    <div class="time-ring">
        <div class="time-head">
            <span v-if="today.blockedUntil" class="time-left">{{ blockedUntil }}</span>
            <span v-else-if="today.remainingSeconds === null" class="time-left">{{ t("common.time.unlimited") }}</span>
            <span v-else-if="over" class="time-left">{{ t("dashboard.timeBudget.timesUp") }}</span>
            <span v-else class="time-left"
                >{{ formatDuration(today.remainingSeconds) }}<small>{{ t("dashboard.timeBudget.left") }}</small></span
            >
            <span class="time-used">
                {{ totalSeconds === null ? t("dashboard.timeBudget.used", {used: formatDuration(today.usedSeconds)}) : t("dashboard.timeBudget.usedOf", {used: formatDuration(today.usedSeconds), total: formatDuration(totalSeconds)}) }}
            </span>
        </div>
        <div class="progress" :class="{warn, over}" role="progressbar" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100" :aria-label="t('dashboard.timeBudget.progressLabel')">
            <i v-if="extraPercent" class="extra-span" :style="{width: `${extraPercent}%`}" />
            <span :style="{width: `${percent}%`}" />
        </div>
        <div class="time-foot">
            <span v-if="today.window"
                >{{ t("dashboard.timeBudget.allowed") }} <span class="num">{{ today.window.start }} – {{ today.window.end }}</span></span
            >
            <span v-else>{{ t("dashboard.timeBudget.anyTime") }}</span>
            <span class="row" style="gap: 6px">
                <span v-if="today.extraMinutes" class="badge badge-teal num">{{ t("dashboard.timeBudget.extra", {count: today.extraMinutes}) }}</span>
                <span v-if="today.holiday" class="badge badge-sun">{{ t("dashboard.timeBudget.holiday") }}</span>
            </span>
        </div>
    </div>
</template>
