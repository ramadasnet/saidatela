<script setup lang="ts">
// AI advisor panel: manually trigger usage-based recommendations, inspect cached results and apply actions in one click.
import {AlertCircle, Check, Sparkles} from "lucide-vue-next"
import type {AiRecommendationState, ChildSummary} from "~~/shared/types/api"
import type {AiActionChange, Weekday} from "~~/shared/types/domain"

const props = defineProps<{child: ChildSummary}>()
const children = useChildrenStore()
const {t, dateTime, limit} = useI18n()

const ageInput = ref<string>(props.child.age !== undefined ? String(props.child.age) : "")
const ageTouched = ref(false)
const ageInputId = useId()
const ageHintId = useId()
const ageErrorId = useId()

const state = ref<AiRecommendationState | null>(null)
const loadingInitial = ref(true)
const generating = ref(false)
const applyingId = ref<string | null>(null)
const error = ref("")
const notice = ref("")
const actionMessage = ref("")

// Load the cached recommendation only (never triggers an AI request on open).
async function loadState() {
    loadingInitial.value = true
    error.value = ""
    try {
        state.value = await api<AiRecommendationState>(`/api/children/${props.child.id}/recommendations`)
    } catch (cause) {
        error.value = apiErrorMessage(cause, t("common.errors.generic"))
    } finally {
        loadingInitial.value = false
    }
}

onMounted(loadState)
watch(
    () => props.child.age,
    (next) => {
        if (!ageTouched.value && next !== undefined) {
            ageInput.value = String(next)
        }
    }
)

const parsedAge = computed(() => {
    const trimmed = ageInput.value.trim()
    if (!/^\d+$/.test(trimmed)) {
        return null
    }
    const value = Number(trimmed)
    return value >= 1 && value <= 25 ? value : null
})

const ageInvalid = computed(() => ageTouched.value && parsedAge.value === null)
const ageDescribedBy = computed(() => (ageInvalid.value ? `${ageHintId} ${ageErrorId}` : ageHintId))

const recommendation = computed(() => state.value?.recommendation ?? null)
const lookbackDays = computed(() => state.value?.lookbackDays ?? 14)

// Manually trigger AI recommendations (returns cached result when within the plan's cache window).
async function trigger() {
    ageTouched.value = true
    error.value = ""
    notice.value = ""
    actionMessage.value = ""
    if (parsedAge.value === null) {
        return
    }
    generating.value = true
    try {
        const result = await api<{child: ChildSummary; state: AiRecommendationState}>(`/api/children/${props.child.id}/recommendations`, {
            method: "POST",
            body: {age: parsedAge.value}
        })
        children.upsert(result.child)
        state.value = result.state
        if (result.state.recommendation?.cached && result.state.nextRefreshAt) {
            notice.value = t("dashboard.ai.cachedNotice", {time: dateTime(result.state.nextRefreshAt)})
        }
    } catch (cause) {
        error.value = apiErrorMessage(cause, t("common.errors.generic"))
    } finally {
        generating.value = false
    }
}

// Apply a single recommended action to the child's configuration in one click.
async function applyAction(actionId: string) {
    applyingId.value = actionId
    error.value = ""
    actionMessage.value = ""
    try {
        const result = await api<{child: ChildSummary; state: AiRecommendationState}>(`/api/children/${props.child.id}/recommendations/actions/${actionId}/apply`, {
            method: "POST"
        })
        children.upsert(result.child)
        state.value = result.state
        actionMessage.value = t("dashboard.ai.actionApplied")
    } catch (cause) {
        error.value = apiErrorMessage(cause, t("common.errors.generic"))
    } finally {
        applyingId.value = null
    }
}

// Format a weekday list compactly (Every day, Weekdays, Weekends, or short day names).
function formatDays(days: Weekday[]): string {
    const set = new Set(days)
    if (set.size === 7) {
        return t("dashboard.ai.everyDay")
    }
    if (set.size === 5 && ["mon", "tue", "wed", "thu", "fri"].every((day) => set.has(day as Weekday))) {
        return t("dashboard.ai.weekdaysOnly")
    }
    if (set.size === 2 && set.has("sat") && set.has("sun")) {
        return t("dashboard.ai.weekendsOnly")
    }
    return days.map((day) => t(`common.weekdaysShort.${day}`)).join(", ")
}

// Human-readable preview of what clicking Apply will change.
function describeChange(change: AiActionChange): string {
    switch (change.type) {
        case "set_daily_limits":
            return t("dashboard.ai.changeDailyLimit", {days: formatDays(change.days), limit: limit(change.limitMinutes)})
        case "set_allowed_hours":
            return t("dashboard.ai.changeAllowedHours", {
                days: formatDays(change.days),
                window: change.window ? `${change.window.start} - ${change.window.end}` : t("dashboard.weekLimits.anyTime")
            })
        case "set_app_policy": {
            const app = change.appName || props.child.apps.find((entry) => entry.appId === change.appId)?.name || change.appId
            if (change.policy === "block") return t("dashboard.ai.changeAppBlock", {app})
            if (change.policy === "allow_always") return t("dashboard.ai.changeAppAllow", {app})
            return t("dashboard.ai.changeAppDefault", {app})
        }
        case "set_system_policy": {
            const parts: string[] = []
            if (change.settingsBlocked !== undefined) {
                parts.push(t(change.settingsBlocked ? "dashboard.ai.changeSystemSettingsOn" : "dashboard.ai.changeSystemSettingsOff"))
            }
            if (change.storeBlocked !== undefined) {
                parts.push(t(change.storeBlocked ? "dashboard.ai.changeSystemStoreOn" : "dashboard.ai.changeSystemStoreOff"))
            }
            return parts.join(" · ")
        }
        case "add_schedule":
            return t(change.action === "block_all" ? "dashboard.ai.changeScheduleBlockAll" : "dashboard.ai.changeScheduleAllowOnly", {
                name: change.name,
                days: formatDays(change.days),
                start: change.start,
                end: change.end
            })
        case "set_bonuses": {
            if (!change.bonuses) {
                return t("dashboard.ai.changeBonusesDisable")
            }
            return t(change.bonuses.period === "week" ? "dashboard.ai.changeBonusesWeek" : "dashboard.ai.changeBonusesMonth", {
                count: change.bonuses.count,
                minutes: change.bonuses.minutes,
                maxPerDay: change.bonuses.maxPerDay
            })
        }
    }
}
</script>

<template>
    <div class="stack" style="gap: 20px">
        <form class="card" novalidate @submit.prevent="trigger">
            <div class="card-header">
                <h3 class="row" style="gap: 8px"><Sparkles :size="18" /> {{ t("dashboard.ai.title") }}</h3>
                <span v-if="state && !state.canRefresh" class="badge badge-gray">{{ t("dashboard.ai.cachedBadge") }}</span>
            </div>
            <p class="card-note">{{ t("dashboard.ai.note", {name: child.name, days: lookbackDays}) }}</p>

            <p v-if="state && !state.configured" class="alert alert-info" style="margin-bottom: 16px">{{ t("dashboard.ai.notConfigured") }}</p>

            <div class="ai-trigger-row">
                <div class="field ai-age-field">
                    <label :for="ageInputId">{{ t("dashboard.ai.ageLabel") }}</label>
                    <span :id="ageHintId" class="muted ai-hint">{{ t("dashboard.ai.ageHint", {name: child.name}) }}</span>
                    <input
                        :id="ageInputId"
                        v-model="ageInput"
                        class="input compact ai-age-input"
                        :class="{'age-invalid': ageInvalid}"
                        type="number"
                        inputmode="numeric"
                        min="1"
                        max="25"
                        step="1"
                        required
                        :placeholder="t('dashboard.fields.agePlaceholder')"
                        :aria-invalid="ageInvalid ? 'true' : 'false'"
                        :aria-describedby="ageDescribedBy"
                        @blur="ageTouched = true"
                    />
                    <span v-if="ageInvalid" :id="ageErrorId" class="ai-field-error">
                        <AlertCircle :size="14" aria-hidden="true" />
                        {{ t("dashboard.ai.ageError") }}
                    </span>
                </div>
                <div class="ai-submit">
                    <button class="button button-primary" type="submit" :disabled="generating || loadingInitial || (state !== null && !state.configured)">
                        <Sparkles :size="16" />
                        {{ recommendation && state?.canRefresh ? t("dashboard.ai.refresh") : t("dashboard.ai.generate") }}
                    </button>
                </div>
            </div>

            <p v-if="state" class="muted ai-cache-note">
                <template v-if="state.nextRefreshAt">
                    {{ t("dashboard.ai.nextRefresh", {time: dateTime(state.nextRefreshAt)}) }}
                </template>
                <template v-else-if="state.isPaid">
                    {{ t("dashboard.ai.cachePolicyPaid", {hours: state.cacheHours}) }}
                </template>
                <template v-else>
                    {{ t("dashboard.ai.cachePolicyFree", {days: Math.max(1, Math.round(state.cacheHours / 24))}) }}
                    <NuxtLink to="/pricing" class="ai-upgrade-link">{{ t("dashboard.ai.upgradeForFaster") }}</NuxtLink>
                </template>
            </p>

            <div v-if="generating" class="ai-loading" role="status" aria-live="polite">
                <progress class="ai-spinner" :aria-label="t('dashboard.ai.generating')" />
                <span>{{ t("dashboard.ai.generating") }}</span>
            </div>

            <p v-if="notice" class="alert alert-info" role="status" style="margin-top: 14px">{{ notice }}</p>
            <p v-if="error" class="alert alert-error" role="alert" style="margin-top: 14px">{{ error }}</p>
        </form>

        <template v-if="recommendation">
            <div class="card">
                <div class="card-header">
                    <h3>{{ t("dashboard.ai.summaryTitle") }}</h3>
                    <span class="badge badge-gray mono">{{ recommendation.model }}</span>
                </div>
                <p class="muted ai-meta">
                    {{ t("dashboard.ai.generatedMeta", {time: dateTime(recommendation.createdAt), age: recommendation.childAge, days: recommendation.lookbackDays}) }}
                </p>
                <p class="ai-summary">{{ recommendation.summary }}</p>

                <template v-if="recommendation.insights.length">
                    <p class="eyebrow plain" style="margin: 20px 0 10px">{{ t("dashboard.ai.insightsTitle") }}</p>
                    <ul class="ai-insights">
                        <li v-for="(item, index) in recommendation.insights" :key="index">{{ item }}</li>
                    </ul>
                </template>
            </div>

            <div class="card">
                <div class="card-header">
                    <h3>{{ t("dashboard.ai.actionsTitle") }}</h3>
                </div>
                <p v-if="actionMessage" class="alert alert-success" role="status" style="margin-bottom: 14px">{{ actionMessage }}</p>
                <p v-if="!recommendation.actions.length" class="muted" style="margin: 0">{{ t("dashboard.ai.actionsEmpty") }}</p>
                <ul v-else class="ai-actions">
                    <li v-for="action in recommendation.actions" :key="action.id" class="ai-action-item">
                        <div class="ai-action-body">
                            <div class="ai-action-head">
                                <strong>{{ action.title }}</strong>
                                <span class="badge badge-accent">{{ describeChange(action.change) }}</span>
                            </div>
                            <p class="muted ai-action-reason">{{ action.reason }}</p>
                        </div>
                        <div class="ai-action-control">
                            <span v-if="action.appliedAt" class="badge badge-teal"><Check :size="14" /> {{ t("dashboard.ai.applied") }}</span>
                            <button v-else class="button button-primary button-small" type="button" :disabled="applyingId !== null" @click="applyAction(action.id)">
                                {{ applyingId === action.id ? t("dashboard.ai.applying") : t("dashboard.ai.apply") }}
                            </button>
                        </div>
                    </li>
                </ul>
            </div>
        </template>
    </div>
</template>

<style>
@property --ai-arc-start {
    syntax: "<angle>";
    inherits: false;
    initial-value: 0deg;
}
@property --ai-arc-end {
    syntax: "<angle>";
    inherits: false;
    initial-value: 0deg;
}
@property --ai-dash-animation {
    syntax: "*";
    inherits: false;
    initial-value:
        ,
        ai-spinner-dash 3s ease-in-out infinite;
}

@keyframes ai-spinner-spin {
    to {
        rotate: 1turn;
    }
}

@keyframes ai-spinner-dash {
    from {
        --ai-arc-start: 0deg;
        --ai-arc-end: 3deg;
    }
    50% {
        --ai-arc-start: 100deg;
        --ai-arc-end: 358deg;
    }
    to {
        --ai-arc-start: 360deg;
        --ai-arc-end: 363deg;
    }
}

progress.ai-spinner:indeterminate::-webkit-progress-bar,
progress.ai-spinner:indeterminate::-webkit-progress-value,
progress.ai-spinner:indeterminate::-moz-progress-bar,
progress.ai-spinner:indeterminate::slider-fill {
    display: none;
    background: none;
}

progress.ai-spinner:indeterminate {
    --_from: calc(90deg + var(--ai-arc-start, 0deg));
    --_to: calc(90deg + var(--ai-arc-end, 158deg));
    --size: 22px;
    --thickness: 3px;
    --spinner-color: var(--accent-deep);
    --track-color: var(--line);
    --spinner-duration: 1.5s;
    --_used-spinner-duration: var(--spinner-duration);
    position: relative;
    flex: none;
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    appearance: none;
    background: conic-gradient(from var(--_from), var(--spinner-color) calc(var(--_to) - var(--_from)), transparent 0) var(--track-color);
    animation: ai-spinner-spin var(--_used-spinner-duration) linear infinite var(--ai-dash-animation,);
}

@supports (background-clip: border-area) {
    progress.ai-spinner:indeterminate {
        background-clip: border-area;
        border: var(--thickness) solid transparent;
        background-origin: border-box;
    }
}

@supports not (background-clip: border-area) {
    progress.ai-spinner:indeterminate {
        --clip-boundary: calc(100% - var(--thickness));
        mask-image: radial-gradient(farthest-side, transparent var(--clip-boundary), black var(--clip-boundary));
        border: 0;
    }
}

@media (forced-colors: active) {
    progress.ai-spinner:indeterminate {
        forced-color-adjust: none;
        --spinner-color: CanvasText;
        --track-color: Canvas;
    }
}

@media (prefers-reduced-motion: reduce) {
    progress.ai-spinner:indeterminate {
        --_used-spinner-duration: 6s;
        --ai-dash-animation: ;
        --ai-arc-end: 158deg;
    }
}
</style>

<style scoped>
.ai-trigger-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 16px;
}
.ai-age-field {
    flex: 1 1 220px;
    max-width: 360px;
}
.ai-hint {
    font-size: 0.84rem;
    font-weight: 400;
}
.ai-age-input {
    width: 110px;
}
.ai-age-input:is(:user-invalid, .age-invalid) {
    border-color: var(--danger);
    background-color: var(--danger-soft);
}
.ai-field-error {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.84rem;
    font-weight: 500;
    color: var(--danger);
}
.ai-submit {
    display: flex;
    align-items: center;
}
.ai-cache-note {
    margin: 14px 0 0;
    font-size: 0.86rem;
}
.ai-upgrade-link {
    color: var(--accent-deep);
    text-decoration: underline;
    text-underline-offset: 3px;
    margin-left: 4px;
}
.ai-loading {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 16px;
    padding: 12px 14px;
    border-radius: var(--radius-small);
    background: var(--paper);
    color: var(--ink-2);
    font-size: 0.92rem;
}
.ai-meta {
    font-size: 0.84rem;
    margin: -4px 0 14px;
}
.ai-summary {
    margin: 0;
    line-height: 1.65;
}
.ai-insights {
    margin: 0;
    padding-left: 20px;
    display: grid;
    gap: 8px;
}
.ai-actions {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 12px;
}
.ai-action-item {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 16px;
    border: 1px solid var(--line);
    border-radius: var(--radius-small);
    background: var(--paper);
}
.ai-action-body {
    min-width: 0;
    flex: 1;
}
.ai-action-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 6px;
}
.ai-action-reason {
    margin: 0;
    font-size: 0.9rem;
}
.ai-action-control {
    flex: none;
    display: flex;
    align-items: center;
}
@media (max-width: 640px) {
    .ai-submit,
    .ai-submit .button {
        width: 100%;
    }
    .ai-action-item {
        flex-direction: column;
        align-items: stretch;
    }
    .ai-action-control .button {
        width: 100%;
    }
}
</style>
