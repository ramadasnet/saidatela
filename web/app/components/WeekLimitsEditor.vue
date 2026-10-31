<script setup lang="ts">
// Edit the per weekday daily limit and allowed time window of a child.
import type {ChildSummary} from "~~/shared/types/api"
import {weekdayLabels, weekdays, type ClockWindow, type Weekday} from "~~/shared/types/domain"

const props = defineProps<{child: ChildSummary}>()
const children = useChildrenStore()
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

const {form, saved} = useFormSync(toForm)

// Inline validation pointing at the offending weekday before anything reaches the server.
const formError = computed(() => {
    for (const day of weekdays) {
        const entry = form.value[day]
        const problem = (entry.limited ? limitError(entry.hours, entry.minutes) : "") || (entry.restricted ? windowError(entry.start, entry.end) : "")
        if (problem) {
            return `${weekdayLabels[day]}: ${problem.charAt(0).toUpperCase()}${problem.slice(1)}`
        }
    }
    return ""
})

// Copy Monday's values to every other weekday.
function applyToAll() {
    const monday = form.value.mon
    for (const day of weekdays) {
        form.value[day] = {...monday}
    }
}

async function save() {
    const dailyLimitMinutes = Object.fromEntries(weekdays.map((day) => [day, form.value[day].limited ? form.value[day].hours * 60 + form.value[day].minutes : null])) as Record<Weekday, number | null>
    const windows = Object.fromEntries(weekdays.map((day) => [day, form.value[day].restricted ? ({start: form.value[day].start, end: form.value[day].end} as ClockWindow) : null])) as Record<Weekday, ClockWindow | null>
    const sent = JSON.parse(JSON.stringify(form.value))
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {dailyLimitMinutes, windows}}}), "Screen time saved. Devices will update within a minute.")
    if (updated) {
        children.upsert(updated)
        saved(sent)
    }
}
</script>

<template>
    <form class="card" @submit.prevent="save">
        <div class="card-header">
            <h3>Daily limits and allowed hours</h3>
            <button class="button button-small" type="button" @click="applyToAll">Copy Monday to all days</button>
        </div>
        <p class="card-note">The daily limit is shared across all of {{ child.name }}'s devices. Outside the allowed hours every device is blocked completely.</p>
        <div class="week-grid">
            <div v-for="day in weekdays" :key="day" class="week-row">
                <label>{{ weekdayLabels[day] }}</label>
                <div class="controls">
                    <span class="group">
                        <label class="checkbox"><input v-model="form[day].limited" type="checkbox" /> Limit</label>
                        <template v-if="form[day].limited">
                            <input v-model.number="form[day].hours" class="input compact" type="number" min="0" max="24" :aria-label="`${weekdayLabels[day]} hours`" style="width: 60px" /> h
                            <input v-model.number="form[day].minutes" class="input compact" type="number" min="0" max="59" step="5" :aria-label="`${weekdayLabels[day]} minutes`" style="width: 60px" /> min
                        </template>
                        <span v-else>Unlimited</span>
                    </span>
                    <span class="group">
                        <label class="checkbox"><input v-model="form[day].restricted" type="checkbox" /> Hours</label>
                        <template v-if="form[day].restricted"
                            ><input v-model="form[day].start" class="input compact" type="time" :aria-label="`${weekdayLabels[day]} start`" /> –
                            <input v-model="form[day].end" class="input compact" type="time" :aria-label="`${weekdayLabels[day]} end`"
                        /></template>
                        <span v-else>Any time</span>
                    </span>
                </div>
            </div>
        </div>
        <div class="form-actions">
            <button class="button button-primary" type="submit" :disabled="busy || Boolean(formError)">Save screen time</button>
            <span v-if="formError" class="alert alert-error">{{ formError }}</span>
            <span v-if="success" class="alert alert-success">{{ success }}</span>
            <span v-if="error" class="alert alert-error">{{ error }}</span>
        </div>
    </form>
</template>
