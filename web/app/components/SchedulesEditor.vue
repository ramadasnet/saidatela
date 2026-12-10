<script setup lang="ts">
// Weekly schedules: allow only specific apps or block everything during a time range.
import {Plus, Trash2} from "lucide-vue-next"
import type {ChildSummary, PlanLimits} from "~~/shared/types/api"
import {weekdays, type Schedule, type Weekday} from "~~/shared/types/domain"

const props = defineProps<{child: ChildSummary; limits: PlanLimits}>()
const children = useChildrenStore()
const {t} = useI18n()
const {busy, error, success, run} = useApiAction()

const {form: schedules, dirty, saved, reset} = useFormSync(() => props.child.config.schedules.map((schedule) => ({...schedule, days: [...schedule.days], apps: [...schedule.apps]})))

// Inline validation naming the offending schedule before anything reaches the server.
const formError = computed(() => {
    for (const schedule of schedules.value) {
        const label = schedule.name.trim() || t("dashboard.schedules.fallbackName")
        const problem = !schedule.name.trim() ? "dashboard.validation.nameRequired" : schedule.days.length ? windowError(schedule.start, schedule.end) : "dashboard.validation.noWeekdays"
        if (problem) {
            return t("dashboard.validation.prefixed", {label, message: t(problem)})
        }
    }
    return ""
})

function add() {
    schedules.value.push({id: "", name: t("dashboard.schedules.newName"), days: ["mon", "tue", "wed", "thu", "fri"], start: "15:00", end: "17:00", action: "allow_only", apps: []})
}

function toggleDay(schedule: Schedule, day: Weekday) {
    schedule.days = schedule.days.includes(day) ? schedule.days.filter((entry) => entry !== day) : [...schedule.days, day]
}

function toggleApp(schedule: Schedule, appId: string) {
    schedule.apps = schedule.apps.includes(appId) ? schedule.apps.filter((entry) => entry !== appId) : [...schedule.apps, appId]
}

async function save(): Promise<boolean> {
    // Plans without custom schedules may still save an empty list to delete leftover stored schedules.
    if ((!props.limits.customSchedules && schedules.value.length > 0) || formError.value) {
        return false
    }
    const payload = schedules.value.map((schedule) => ({...schedule, id: schedule.id || undefined}))
    const sent = JSON.parse(JSON.stringify(schedules.value))
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {schedules: payload}}}), t("dashboard.schedules.saved"))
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
            <h3>{{ t("dashboard.schedules.title") }}</h3>
            <button class="button button-small" type="button" :disabled="!limits.customSchedules" @click="add"><Plus :size="15" /> {{ t("dashboard.schedules.add") }}</button>
        </div>
        <p v-if="!limits.customSchedules" class="alert alert-warn">
            {{ t("dashboard.schedules.requiresPlan") }} <NuxtLink to="/pricing" style="text-decoration: underline">{{ t("dashboard.schedules.upgradeToCreate") }}</NuxtLink>
        </p>
        <p class="muted" style="font-size: 0.9rem">
            {{ t("dashboard.schedules.whileActive") }} <strong>{{ t("dashboard.schedules.allowOnly") }}</strong> {{ t("dashboard.schedules.allowOnlyHelp") }} <strong>{{ t("dashboard.schedules.blockAll") }}</strong>
            {{ t("dashboard.schedules.blockAllHelp") }} {{ t("dashboard.schedules.precedence") }}
        </p>
        <div v-if="!schedules.length" class="empty">{{ t("dashboard.schedules.empty") }}</div>
        <div class="stack">
            <div v-for="(schedule, index) in schedules" :key="schedule.id || index" class="schedule-card">
                <div class="form-row">
                    <label class="field">{{ t("dashboard.fields.name") }} <input v-model="schedule.name" class="input" type="text" required maxlength="60" /></label>
                    <label class="field">
                        {{ t("dashboard.schedules.action") }}
                        <select v-model="schedule.action" class="select">
                            <option value="allow_only">{{ t("dashboard.schedules.actionAllowOnly") }}</option>
                            <option value="block_all">{{ t("dashboard.schedules.actionBlockAll") }}</option>
                        </select>
                    </label>
                    <label class="field">{{ t("dashboard.schedules.from") }} <input v-model="schedule.start" class="input" type="time" required /></label>
                    <label class="field">{{ t("dashboard.schedules.until") }} <input v-model="schedule.end" class="input" type="time" required /></label>
                    <button class="icon-button" type="button" :title="t('dashboard.schedules.remove')" :aria-label="t('dashboard.schedules.remove')" @click="schedules.splice(index, 1)"><Trash2 :size="16" /></button>
                </div>
                <div class="chips">
                    <button v-for="day in weekdays" :key="day" class="chip" :class="{active: schedule.days.includes(day)}" type="button" @click="toggleDay(schedule, day)">{{ t(`common.weekdaysShort.${day}`) }}</button>
                </div>
                <div v-if="schedule.action === 'allow_only'">
                    <p class="muted" style="font-size: 0.85rem; margin-bottom: 8px">{{ t("dashboard.schedules.allowedApps", {count: schedule.apps.length}) }}</p>
                    <div v-if="!child.apps.length" class="muted" style="font-size: 0.85rem">{{ t("dashboard.schedules.noApps") }}</div>
                    <div v-else class="chips">
                        <button v-for="app in child.apps" :key="app.appId" class="chip" :class="{active: schedule.apps.includes(app.appId)}" type="button" @click="toggleApp(schedule, app.appId)">{{ app.name }}</button>
                    </div>
                </div>
            </div>
        </div>
        <div class="form-actions">
            <button class="button button-primary" type="submit" :disabled="busy || !dirty || Boolean(formError) || (!limits.customSchedules && schedules.length > 0)">{{ t("dashboard.schedules.save") }}</button>
            <span v-if="formError" class="alert alert-error">{{ formError }}</span>
            <span v-if="success" class="alert alert-success">{{ success }}</span>
            <span v-if="error" class="alert alert-error">{{ error }}</span>
        </div>
    </form>
</template>
