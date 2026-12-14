<script setup lang="ts">
// Holiday mode: alternative limit and hours between two dates.
import type {ChildSummary} from "~~/shared/types/api"

const props = defineProps<{child: ChildSummary}>()
const children = useChildrenStore()
const {t} = useI18n()
const {error, run} = useApiAction()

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

function datesError(startDate: string, endDate: string) {
    if (!startDate || !endDate) {
        return "dashboard.validation.dateMissing" as const
    }
    return endDate < startDate ? ("dashboard.validation.endBeforeStart" as const) : ""
}

// Inline validation for the date range, the daily limit and the allowed hours.
const formError = computed(() => {
    const problem = datesError(form.value.startDate, form.value.endDate) || (form.value.limited ? limitError(form.value.hours, form.value.minutes) : "") || (form.value.restricted ? windowError(form.value.start, form.value.end) : "")
    return problem ? t(problem) : ""
})

async function save(): Promise<boolean> {
    if (form.value.enabled && formError.value) {
        return false
    }
    const draft = {...form.value}
    const fallback = formError.value ? toForm() : null
    const sent = fallback
        ? {
              ...draft,
              enabled: false,
              ...(datesError(draft.startDate, draft.endDate) ? {startDate: fallback.startDate, endDate: fallback.endDate} : {}),
              ...(draft.limited && limitError(draft.hours, draft.minutes) ? {limited: fallback.limited, hours: fallback.hours, minutes: fallback.minutes} : {}),
              ...(draft.restricted && windowError(draft.start, draft.end) ? {restricted: fallback.restricted, start: fallback.start, end: fallback.end} : {})
          }
        : draft
    const holiday = {
        enabled: sent.enabled,
        startDate: sent.startDate,
        endDate: sent.endDate,
        dailyLimitMinutes: sent.limited ? sent.hours * 60 + sent.minutes : null,
        window: sent.restricted ? {start: sent.start, end: sent.end} : null
    }
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {holiday}}}))
    if (updated) {
        children.upsert(updated)
        if (sent !== draft && JSON.stringify(form.value) === JSON.stringify(draft)) {
            form.value = sent
        }
        saved(sent)
        return true
    }
    return false
}

const formEl = ref<HTMLFormElement | null>(null)
registerUnsavedForm(
    dirty,
    save,
    reset,
    formEl,
    computed(() => (form.value.enabled ? formError.value : "") || error.value)
)
</script>

<template>
    <form ref="formEl" class="card" @submit.prevent="save">
        <div class="card-header">
            <h3>{{ t("dashboard.holiday.title") }}</h3>
            <button class="switch" :class="{on: form.enabled}" type="button" role="switch" :aria-checked="form.enabled" :aria-label="t('dashboard.holiday.enable')" @click="form.enabled = !form.enabled" />
        </div>
        <p class="card-note">{{ t("dashboard.holiday.note") }}</p>
        <p v-if="child.today.holiday" class="alert alert-warn">{{ t("dashboard.holiday.activeToday") }}</p>
        <fieldset class="holiday-fields" :disabled="!form.enabled">
            <div class="form-row">
                <label class="field">{{ t("dashboard.holiday.startDate") }} <input v-model="form.startDate" class="input" type="date" required /></label>
                <label class="field">{{ t("dashboard.holiday.endDate") }} <input v-model="form.endDate" class="input" type="date" required :min="form.startDate" /></label>
            </div>
            <div class="form-row" style="margin-top: 16px; align-items: center">
                <label class="checkbox"><input v-model="form.limited" type="checkbox" /> {{ t("dashboard.holiday.dailyLimit") }}</label>
                <div v-if="form.limited" class="holiday-window">
                    <input v-model.number="form.hours" class="input compact" type="number" min="0" max="24" style="width: 64px" :aria-label="t('dashboard.units.hoursLabel')" /> {{ t("dashboard.units.hours") }}
                    <input v-model.number="form.minutes" class="input compact" type="number" min="0" max="59" step="5" style="width: 64px" :aria-label="t('dashboard.units.minutesLabel')" /> {{ t("dashboard.units.minutes") }}
                </div>
                <span v-else class="muted">{{ t("common.time.unlimited") }}</span>
            </div>
            <div class="form-row" style="margin-top: 16px; align-items: center">
                <label class="checkbox"><input v-model="form.restricted" type="checkbox" /> {{ t("dashboard.holiday.allowedHours") }}</label>
                <div v-if="form.restricted" class="holiday-window">
                    <input v-model="form.start" class="input compact" type="time" :aria-label="t('dashboard.units.start')" /> – <input v-model="form.end" class="input compact" type="time" :aria-label="t('dashboard.units.end')" />
                </div>
                <span v-else class="muted">{{ t("dashboard.holiday.anyTime") }}</span>
            </div>
        </fieldset>
        <div v-if="form.enabled && formError" class="form-actions">
            <span class="alert alert-error">{{ formError }}</span>
        </div>
    </form>
</template>

<style scoped>
.holiday-fields {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
}
.holiday-fields:disabled {
    opacity: 0.55;
}
.holiday-window {
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: 100%;
}
.holiday-window input {
    min-width: 0;
}
</style>
