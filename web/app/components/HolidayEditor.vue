<script setup lang="ts">
// Holiday mode: alternative limit and hours between two dates.
import type {ChildSummary} from "~~/shared/types/api"

const props = defineProps<{child: ChildSummary}>()
const children = useChildrenStore()
const {busy, error, success, run} = useApiAction()

function toForm() {
    const holiday = props.child.config.holiday
    const limit = holiday?.dailyLimitMinutes ?? 240
    return {
        enabled: holiday?.enabled ?? false,
        startDate: holiday?.startDate ?? props.child.today.date,
        endDate: holiday?.endDate ?? props.child.today.date,
        limited: holiday ? holiday.dailyLimitMinutes !== null : true,
        hours: Math.floor(limit / 60),
        minutes: limit % 60,
        restricted: holiday ? holiday.window !== null : true,
        start: holiday?.window?.start ?? "09:00",
        end: holiday?.window?.end ?? "22:00"
    }
}

const {form, saved} = useFormSync(toForm)

// Inline validation for the date range, the daily limit and the allowed hours.
const formError = computed(() => {
    if (form.value.endDate < form.value.startDate) {
        return "The end date must be on or after the start date."
    }
    const problem = (form.value.limited ? limitError(form.value.hours, form.value.minutes) : "") || (form.value.restricted ? windowError(form.value.start, form.value.end) : "")
    return problem ? `${problem.charAt(0).toUpperCase()}${problem.slice(1)}` : ""
})

async function save() {
    const holiday = {
        enabled: form.value.enabled,
        startDate: form.value.startDate,
        endDate: form.value.endDate,
        dailyLimitMinutes: form.value.limited ? form.value.hours * 60 + form.value.minutes : null,
        window: form.value.restricted ? {start: form.value.start, end: form.value.end} : null
    }
    const sent = JSON.parse(JSON.stringify(form.value))
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {holiday}}}), "Holiday mode saved.")
    if (updated) {
        children.upsert(updated)
        saved(sent)
    }
}
</script>

<template>
    <form class="card" @submit.prevent="save">
        <div class="card-header">
            <h3>Holiday mode</h3>
            <button class="switch" :class="{on: form.enabled}" type="button" role="switch" :aria-checked="form.enabled" aria-label="Enable holiday mode" @click="form.enabled = !form.enabled" />
        </div>
        <p class="card-note">Between the two dates the holiday limit and hours replace the weekly configuration. Holiday mode switches itself off once the end date has passed.</p>
        <p v-if="child.today.holiday" class="alert alert-warn">Holiday mode is active today.</p>
        <div class="form-row">
            <label class="field">Start date <input v-model="form.startDate" class="input" type="date" required /></label>
            <label class="field">End date <input v-model="form.endDate" class="input" type="date" required :min="form.startDate" /></label>
        </div>
        <div class="form-row" style="margin-top: 16px; align-items: center">
            <label class="checkbox"><input v-model="form.limited" type="checkbox" /> Daily limit</label>
            <template v-if="form.limited">
                <input v-model.number="form.hours" class="input compact" type="number" min="0" max="24" style="width: 64px" aria-label="Hours" /> h
                <input v-model.number="form.minutes" class="input compact" type="number" min="0" max="59" step="5" style="width: 64px" aria-label="Minutes" /> min
            </template>
            <span v-else class="muted">Unlimited</span>
        </div>
        <div class="form-row" style="margin-top: 16px; align-items: center">
            <label class="checkbox"><input v-model="form.restricted" type="checkbox" /> Allowed hours</label>
            <template v-if="form.restricted"> <input v-model="form.start" class="input compact" type="time" aria-label="Start" /> – <input v-model="form.end" class="input compact" type="time" aria-label="End" /> </template>
            <span v-else class="muted">Any time</span>
        </div>
        <div class="form-actions">
            <button class="button button-primary" type="submit" :disabled="busy || Boolean(formError)">Save holiday mode</button>
            <span v-if="formError" class="alert alert-error">{{ formError }}</span>
            <span v-if="success" class="alert alert-success">{{ success }}</span>
            <span v-if="error" class="alert alert-error">{{ error }}</span>
        </div>
    </form>
</template>
