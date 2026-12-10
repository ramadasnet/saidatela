<script setup lang="ts">
// Holiday mode: alternative limit and hours between two dates.
import type {ChildSummary} from "~~/shared/types/api"

const props = defineProps<{child: ChildSummary}>()
const children = useChildrenStore()
const {t} = useI18n()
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

const {form, dirty, saved, reset} = useFormSync(toForm)

// Inline validation for the date range, the daily limit and the allowed hours.
const formError = computed(() => {
    if (!form.value.startDate || !form.value.endDate) {
        return t("dashboard.validation.dateMissing")
    }
    if (form.value.endDate < form.value.startDate) {
        return t("dashboard.validation.endBeforeStart")
    }
    const problem = (form.value.limited ? limitError(form.value.hours, form.value.minutes) : "") || (form.value.restricted ? windowError(form.value.start, form.value.end) : "")
    return problem ? t(problem) : ""
})

async function save(): Promise<boolean> {
    if (formError.value) {
        return false
    }
    const holiday = {
        enabled: form.value.enabled,
        startDate: form.value.startDate,
        endDate: form.value.endDate,
        dailyLimitMinutes: form.value.limited ? form.value.hours * 60 + form.value.minutes : null,
        window: form.value.restricted ? {start: form.value.start, end: form.value.end} : null
    }
    const sent = JSON.parse(JSON.stringify(form.value))
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {holiday}}}), t("dashboard.holiday.saved"))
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
            <h3>{{ t("dashboard.holiday.title") }}</h3>
            <button class="switch" :class="{on: form.enabled}" type="button" role="switch" :aria-checked="form.enabled" :aria-label="t('dashboard.holiday.enable')" @click="form.enabled = !form.enabled" />
        </div>
        <p class="card-note">{{ t("dashboard.holiday.note") }}</p>
        <p v-if="child.today.holiday" class="alert alert-warn">{{ t("dashboard.holiday.activeToday") }}</p>
        <div class="form-row">
            <label class="field">{{ t("dashboard.holiday.startDate") }} <input v-model="form.startDate" class="input" type="date" required /></label>
            <label class="field">{{ t("dashboard.holiday.endDate") }} <input v-model="form.endDate" class="input" type="date" required :min="form.startDate" /></label>
        </div>
        <div class="form-row" style="margin-top: 16px; align-items: center">
            <label class="checkbox"><input v-model="form.limited" type="checkbox" /> {{ t("dashboard.holiday.dailyLimit") }}</label>
            <template v-if="form.limited">
                <input v-model.number="form.hours" class="input compact" type="number" min="0" max="24" style="width: 64px" :aria-label="t('dashboard.units.hoursLabel')" /> {{ t("dashboard.units.hours") }}
                <input v-model.number="form.minutes" class="input compact" type="number" min="0" max="59" step="5" style="width: 64px" :aria-label="t('dashboard.units.minutesLabel')" /> {{ t("dashboard.units.minutes") }}
            </template>
            <span v-else class="muted">{{ t("common.time.unlimited") }}</span>
        </div>
        <div class="form-row" style="margin-top: 16px; align-items: center">
            <label class="checkbox"><input v-model="form.restricted" type="checkbox" /> {{ t("dashboard.holiday.allowedHours") }}</label>
            <template v-if="form.restricted">
                <input v-model="form.start" class="input compact" type="time" :aria-label="t('dashboard.units.start')" /> – <input v-model="form.end" class="input compact" type="time" :aria-label="t('dashboard.units.end')" />
            </template>
            <span v-else class="muted">{{ t("dashboard.holiday.anyTime") }}</span>
        </div>
        <div class="form-actions">
            <button class="button button-primary" type="submit" :disabled="busy || !dirty || Boolean(formError)">{{ t("dashboard.holiday.save") }}</button>
            <span v-if="formError" class="alert alert-error">{{ formError }}</span>
            <span v-if="success" class="alert alert-success">{{ success }}</span>
            <span v-if="error" class="alert alert-error">{{ error }}</span>
        </div>
    </form>
</template>
