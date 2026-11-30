<script setup lang="ts">
// Weekly AI advices of every child on the dashboard overview, with one-click actions.
// The child's age is set in the child settings; without it the panel links there.
import {Check, Sparkles} from "lucide-vue-next"
import type {AiRecommendationSummary, ChildSummary, FamilySummary} from "~~/shared/types/api"
import type {AiActionChange, Weekday} from "~~/shared/types/domain"

const props = defineProps<{schedule: FamilySummary["aiAdvice"]}>()
const children = useChildrenStore()
const {t, dateTime, limit} = useI18n()
const {busy, error, success, run} = useApiAction()

const {data: recommendations, error: loadError, refresh} = await useFetch<AiRecommendationSummary[]>("/api/family/recommendations", {server: false, lazy: true})
const entries = computed(() => children.list.map((child) => ({child, recommendation: recommendations.value?.find((entry) => entry.childId === child.id)})))

// Apply a single recommended action to the child's configuration in one click.
async function applyAction(child: ChildSummary, actionId: string) {
    const result = await run(() => api<{child: ChildSummary}>(`/api/children/${child.id}/recommendations/actions/${actionId}/apply`, {method: "POST"}), t("dashboard.ai.actionApplied"))
    if (result) {
        children.upsert(result.child)
    }
    // Also after a failure: newer advices may have replaced the ones on screen.
    await refresh()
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
function describeChange(child: ChildSummary, change: AiActionChange): string {
    switch (change.type) {
        case "set_daily_limits":
            return t("dashboard.ai.changeDailyLimit", {days: formatDays(change.days), limit: limit(change.limitMinutes)})
        case "set_allowed_hours":
            return t("dashboard.ai.changeAllowedHours", {
                days: formatDays(change.days),
                window: change.window ? `${change.window.start} - ${change.window.end}` : t("dashboard.weekLimits.anyTime")
            })
        case "set_app_policy": {
            const app = change.appName || child.apps.find((entry) => entry.appId === change.appId)?.name || change.appId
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
    <section class="card ai-advices">
        <div class="card-header">
            <h3 class="row" style="gap: 8px"><Sparkles :size="18" /> {{ t("dashboard.ai.title") }}</h3>
        </div>
        <p v-if="success" class="alert alert-success" role="status">{{ success }}</p>
        <p v-if="error" class="alert alert-error" role="alert">{{ error }}</p>
        <div v-if="loadError" class="alert alert-error alert-row" role="alert">
            {{ t("common.errors.generic") }} <button class="button button-small" type="button" @click="refresh()">{{ t("dashboard.actions.retry") }}</button>
        </div>
        <template v-if="recommendations">
            <article v-for="{child, recommendation} in entries" :key="child.id" class="ai-child">
                <div class="row" style="gap: 10px">
                    <ChildAvatar :name="child.name" :color="child.color" />
                    <strong>{{ child.name }}</strong>
                    <small v-if="recommendation" class="muted">{{ t("dashboard.ai.generated", {time: dateTime(recommendation.createdAt)}) }}</small>
                </div>
                <template v-if="recommendation">
                    <p class="ai-summary">{{ recommendation.summary }}</p>
                    <ul v-if="recommendation.insights.length" class="ai-insights">
                        <li v-for="(item, index) in recommendation.insights" :key="index">{{ item }}</li>
                    </ul>
                    <ul v-if="recommendation.actions.length" class="ai-actions">
                        <li v-for="action in recommendation.actions" :key="action.id" class="ai-action-item">
                            <div class="ai-action-body">
                                <div class="ai-action-head">
                                    <strong>{{ action.title }}</strong>
                                    <span class="badge badge-accent">{{ describeChange(child, action.change) }}</span>
                                </div>
                                <p class="muted ai-action-reason">{{ action.reason }}</p>
                            </div>
                            <div class="ai-action-control">
                                <span v-if="action.appliedAt" class="badge badge-teal"><Check :size="14" /> {{ t("dashboard.ai.applied") }}</span>
                                <button v-else class="button button-primary button-small" type="button" :disabled="busy" @click="applyAction(child, action.id)">{{ t("dashboard.ai.apply") }}</button>
                            </div>
                        </li>
                    </ul>
                </template>
                <p v-else-if="child.age === undefined" class="muted ai-summary">
                    {{ t("dashboard.ai.ageRequired", {name: child.name}) }} <NuxtLink class="ai-link" :to="`/dashboard/children/${child.id}?tab=settings`">{{ t("dashboard.ai.ageOpenSettings") }}</NuxtLink>
                </p>
                <p v-else class="muted ai-summary">{{ t("dashboard.ai.pending", {weekday: t(`common.weekdays.${props.schedule.weekday}`), time: props.schedule.time}) }}</p>
            </article>
        </template>
    </section>
</template>

<style scoped>
.ai-advices {
    margin-top: 16px;
}
.ai-advices > .alert {
    margin-bottom: 14px;
}
.ai-child + .ai-child {
    margin-top: 20px;
    padding-top: 20px;
    border-top: 1px solid var(--line);
}
.ai-summary {
    margin: 10px 0 0;
    line-height: 1.65;
}
.ai-link {
    color: var(--accent-deep);
    text-decoration: underline;
    text-underline-offset: 3px;
}
.ai-insights {
    margin: 10px 0 0;
    padding-left: 20px;
    display: grid;
    gap: 8px;
}
.ai-actions {
    list-style: none;
    margin: 14px 0 0;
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
    .ai-action-item {
        flex-direction: column;
        align-items: stretch;
    }
    .ai-action-control .button {
        width: 100%;
    }
}
</style>
