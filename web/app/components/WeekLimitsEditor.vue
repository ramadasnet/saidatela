<script setup lang="ts">
// Edit the per weekday daily limit and allowed time window of a child.
import type {ChildSummary} from "~~/shared/types/api"
import {weekdays, type ClockWindow, type Weekday} from "~~/shared/types/domain"

const props = defineProps<{child: ChildSummary}>()
const children = useChildrenStore()
const {t} = useI18n()
const {busy, error, success, run} = useApiAction()

interface DayForm {
    limited: boolean
    hours: number
    minutes: number
    restricted: boolean
    start: string
    end: string
}

// Build an editable copy of the configuration.
function toForm(): Record<Weekday, DayForm> {
    return Object.fromEntries(
        weekdays.map((day) => {
            const limit = props.child.config.dailyLimitMinutes[day]
            const window = props.child.config.windows[day]
            return [day, {limited: limit !== null, hours: Math.floor((limit ?? 120) / 60), minutes: (limit ?? 120) % 60, restricted: window !== null, start: window?.start ?? "08:00", end: window?.end ?? "21:00"}]
        })
    ) as Record<Weekday, DayForm>
}

const {form, dirty, saved, reset} = useFormSync(toForm)

// Inline validation pointing at the offending weekday before anything reaches the server.
const formError = computed(() => {
    for (const day of weekdays) {
        const entry = form.value[day]
        const problem = (entry.limited ? limitError(entry.hours, entry.minutes) : "") || (entry.restricted ? windowError(entry.start, entry.end) : "")
        if (problem) {
            return t("dashboard.validation.prefixed", {label: dayName(day), message: t(problem)})
        }
    }
    return ""
})

function dayName(day: Weekday): string {
    return t(`common.weekdays.${day}`)
}

// Copy Monday's values to every other weekday.
function applyToAll() {
    const monday = form.value.mon
    for (const day of weekdays) {
        form.value[day] = {...monday}
    }
}

async function save(): Promise<boolean> {
    if (formError.value) {
        return false
    }
    const dailyLimitMinutes = Object.fromEntries(weekdays.map((day) => [day, form.value[day].limited ? form.value[day].hours * 60 + form.value[day].minutes : null])) as Record<Weekday, number | null>
    const windows = Object.fromEntries(weekdays.map((day) => [day, form.value[day].restricted ? ({start: form.value[day].start, end: form.value[day].end} as ClockWindow) : null])) as Record<Weekday, ClockWindow | null>
    const sent = JSON.parse(JSON.stringify(form.value))
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {dailyLimitMinutes, windows}}}), t("dashboard.weekLimits.saved"))
    if (updated) {
        children.upsert(updated)
        saved(sent)
        return true
    }
    return false
}

const formEl = ref<HTMLFormElement | null>(null)
registerUnsavedForm(dirty, save, reset, formEl)
</script>

<template>
    <form ref="formEl" class="card" @submit.prevent="save">
        <div class="card-header">
            <h3>{{ t("dashboard.weekLimits.title") }}</h3>
            <button class="button button-small" type="button" @click="applyToAll">{{ t("dashboard.weekLimits.copyMonday") }}</button>
        </div>
        <p class="card-note">{{ t("dashboard.weekLimits.note", {name: child.name}) }}</p>
        <div class="week-grid">
            <div v-for="day in weekdays" :key="day" class="week-row">
                <label>{{ dayName(day) }}</label>
                <div class="controls">
                    <span class="group">
                        <label class="checkbox"><input v-model="form[day].limited" type="checkbox" /> {{ t("dashboard.weekLimits.limit") }}</label>
                        <template v-if="form[day].limited">
                            <input v-model.number="form[day].hours" class="input compact" type="number" min="0" max="24" :aria-label="t('dashboard.weekLimits.dayHours', {day: dayName(day)})" style="width: 60px" /> {{ t("dashboard.units.hours") }}
                            <input v-model.number="form[day].minutes" class="input compact" type="number" min="0" max="59" step="5" :aria-label="t('dashboard.weekLimits.dayMinutes', {day: dayName(day)})" style="width: 60px" />
                            {{ t("dashboard.units.minutes") }}
                        </template>
                        <span v-else>{{ t("common.time.unlimited") }}</span>
                    </span>
                    <span class="group">
                        <label class="checkbox"><input v-model="form[day].restricted" type="checkbox" /> {{ t("dashboard.weekLimits.hours") }}</label>
                        <template v-if="form[day].restricted"
                            ><input v-model="form[day].start" class="input compact" type="time" :aria-label="t('dashboard.weekLimits.dayStart', {day: dayName(day)})" /> –
                            <input v-model="form[day].end" class="input compact" type="time" :aria-label="t('dashboard.weekLimits.dayEnd', {day: dayName(day)})"
                        /></template>
                        <span v-else>{{ t("dashboard.weekLimits.anyTime") }}</span>
                    </span>
                </div>
            </div>
        </div>
        <div class="form-actions">
            <button class="button button-primary" type="submit" :disabled="busy || !dirty || Boolean(formError)">{{ t("dashboard.weekLimits.save") }}</button>
            <span v-if="formError" class="alert alert-error">{{ formError }}</span>
            <span v-if="success" class="alert alert-success">{{ success }}</span>
            <span v-if="error" class="alert alert-error">{{ error }}</span>
        </div>
    </form>
</template>
