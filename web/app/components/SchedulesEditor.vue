<script setup lang="ts">
// Weekly schedules: allow only specific apps or block everything during a time range.
import {Plus, Trash2} from "lucide-vue-next"
import type {ChildSummary, PlanLimits} from "~~/shared/types/api"
import {weekdayLabels, weekdays, type Schedule, type Weekday} from "~~/shared/types/domain"

const props = defineProps<{child: ChildSummary; limits: PlanLimits}>()
const children = useChildrenStore()
const {busy, error, success, run} = useApiAction()

const {form: schedules, saved} = useFormSync(() => props.child.config.schedules.map((schedule) => ({...schedule, days: [...schedule.days], apps: [...schedule.apps]})))

// Inline validation naming the offending schedule before anything reaches the server.
const formError = computed(() => {
    for (const schedule of schedules.value) {
        const label = schedule.name.trim() || "Schedule"
        if (!schedule.days.length) {
            return `${label}: select at least one weekday.`
        }
        const problem = windowError(schedule.start, schedule.end)
        if (problem) {
            return `${label}: ${problem.charAt(0).toUpperCase()}${problem.slice(1)}`
        }
    }
    return ""
})

function add() {
    schedules.value.push({id: "", name: "New schedule", days: ["mon", "tue", "wed", "thu", "fri"], start: "15:00", end: "17:00", action: "allow_only", apps: []})
}

function toggleDay(schedule: Schedule, day: Weekday) {
    schedule.days = schedule.days.includes(day) ? schedule.days.filter((entry) => entry !== day) : [...schedule.days, day]
}

function toggleApp(schedule: Schedule, appId: string) {
    schedule.apps = schedule.apps.includes(appId) ? schedule.apps.filter((entry) => entry !== appId) : [...schedule.apps, appId]
}

async function save() {
    const payload = schedules.value.map((schedule) => ({...schedule, id: schedule.id || undefined}))
    const sent = JSON.parse(JSON.stringify(schedules.value))
    const updated = await run(() => $fetch<ChildSummary>(`/api/children/${props.child.id}`, {method: "PATCH", body: {config: {schedules: payload}}}), "Schedules saved.")
    if (updated) {
        children.upsert(updated)
        saved(sent)
    }
}
</script>

<template>
    <form class="card" @submit.prevent="save">
        <div class="card-header">
            <h3>Schedules</h3>
            <button class="button button-small" type="button" :disabled="!limits.customSchedules" @click="add"><Plus :size="15" /> Add schedule</button>
        </div>
        <p v-if="!limits.customSchedules" class="alert alert-warn">Custom schedules require the Plus or Max plan. <NuxtLink to="/pricing" style="text-decoration: underline">Upgrade</NuxtLink> to create them.</p>
        <p class="muted" style="font-size: 0.9rem">
            While a schedule is active, <strong>Allow only</strong> lets the child use just the selected apps (still counting towards the daily limit) and <strong>Block all</strong> locks every app. Allowed hours always take precedence.
        </p>
        <div v-if="!schedules.length" class="empty">No schedules yet.</div>
        <div class="stack">
            <div v-for="(schedule, index) in schedules" :key="schedule.id || index" class="schedule-card">
                <div class="form-row">
                    <label class="field">Name <input v-model="schedule.name" class="input" type="text" required maxlength="60" /></label>
                    <label class="field">
                        Action
                        <select v-model="schedule.action" class="select">
                            <option value="allow_only">Allow only specific apps</option>
                            <option value="block_all">Block all apps</option>
                        </select>
                    </label>
                    <label class="field">From <input v-model="schedule.start" class="input" type="time" required /></label>
                    <label class="field">Until <input v-model="schedule.end" class="input" type="time" required /></label>
                    <button class="icon-button" type="button" title="Remove schedule" aria-label="Remove schedule" @click="schedules.splice(index, 1)"><Trash2 :size="16" /></button>
                </div>
                <div class="chips">
                    <button v-for="day in weekdays" :key="day" class="chip" :class="{active: schedule.days.includes(day)}" type="button" @click="toggleDay(schedule, day)">{{ weekdayLabels[day].slice(0, 3) }}</button>
                </div>
                <div v-if="schedule.action === 'allow_only'">
                    <p class="muted" style="font-size: 0.85rem; margin-bottom: 8px">Allowed apps ({{ schedule.apps.length }} selected)</p>
                    <div v-if="!child.apps.length" class="muted" style="font-size: 0.85rem">No apps reported by the devices yet. On iOS, pick the apps for this schedule on the device.</div>
                    <div v-else class="chips">
                        <button v-for="app in child.apps" :key="app.appId" class="chip" :class="{active: schedule.apps.includes(app.appId)}" type="button" @click="toggleApp(schedule, app.appId)">{{ app.name }}</button>
                    </div>
                </div>
            </div>
        </div>
        <div class="form-actions">
            <button class="button button-primary" type="submit" :disabled="busy || Boolean(formError) || (!limits.customSchedules && schedules.length > 0)">Save schedules</button>
            <span v-if="formError" class="alert alert-error">{{ formError }}</span>
            <span v-if="success" class="alert alert-success">{{ success }}</span>
            <span v-if="error" class="alert alert-error">{{ error }}</span>
        </div>
    </form>
</template>
