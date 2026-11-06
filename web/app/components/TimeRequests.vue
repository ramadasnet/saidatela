<script setup lang="ts">
// Pending extra-time requests from the block screen, with one-click approve / deny.
// A request can only be decided once: the server answers 409 when the other parent was first.
import {Check, X} from "lucide-vue-next"
import type {ChildSummary, TimeRequestSummary} from "~~/shared/types/api"

const props = defineProps<{childId?: string}>()
const emit = defineEmits<{changed: []}>()
const children = useChildrenStore()
const {t, timeAgo} = useI18n()
const {confirmExtraTime} = useConfirm()
const {busy, error, success, run} = useApiAction()

const query = computed(() => (props.childId ? `?childId=${props.childId}&status=pending` : "?status=pending"))
const {data, refresh} = await useFetch<TimeRequestSummary[]>(() => `/api/time-requests${query.value}`, {default: () => [], server: false, lazy: true})

// Pull the fresh child so the time budget reflects the decision before the next poll.
async function refreshChild(childId: string) {
    try {
        children.upsert(await api<ChildSummary>(`/api/children/${childId}`))
    } catch {
        // Best effort only: the regular 60s refresh picks the budget up otherwise.
    }
}

async function decide(request: TimeRequestSummary, action: "approve" | "deny") {
    const child = children.byId(request.childId)
    if (action === "approve" && child && !(await confirmExtraTime(child))) {
        return
    }
    const updated = await run(() => api<TimeRequestSummary>(`/api/time-requests/${request.id}/${action}`, {method: "POST"}), action === "approve" ? t("dashboard.timeRequests.approved", {count: request.minutes}) : t("dashboard.timeRequests.denied"))
    if (updated) {
        await Promise.all([refresh(), refreshChild(request.childId)])
        emit("changed")
    }
}

// Keep pending requests current while the dashboard is open.
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
    timer = setInterval(() => refresh(), 60_000)
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
    <div v-if="data?.length" class="card requests-card">
        <div class="card-header">
            <h3>{{ t("dashboard.timeRequests.title") }}</h3>
            <span class="badge badge-accent num">{{ t("dashboard.timeRequests.pending", {count: data.length}) }}</span>
        </div>
        <ul class="requests">
            <li v-for="request in data" :key="request.id">
                <ChildAvatar :name="request.childName || '?'" :color="children.byId(request.childId)?.color" />
                <div>
                    <div>
                        <strong v-if="request.childName">{{ request.childName }}</strong> {{ t("dashboard.timeRequests.asksFor") }} <span class="minutes">{{ t("common.time.minutesShort", {count: request.minutes}) }}</span>
                    </div>
                    <time :datetime="request.createdAt"
                        >{{ timeAgo(request.createdAt) }}<template v-if="request.deviceName"> · {{ request.deviceName }}</template></time
                    >
                </div>
                <div class="row" style="gap: 8px">
                    <button class="button button-primary button-small" type="button" :disabled="busy" @click="decide(request, 'approve')"><Check :size="15" /> {{ t("dashboard.timeRequests.approve") }}</button>
                    <button class="button button-small" type="button" :disabled="busy" @click="decide(request, 'deny')"><X :size="15" /> {{ t("dashboard.timeRequests.deny") }}</button>
                </div>
            </li>
        </ul>
        <p v-if="success" class="alert alert-success" style="margin-top: 12px">{{ success }}</p>
        <p v-if="error" class="alert alert-error" style="margin-top: 12px">{{ error }}</p>
    </div>
</template>
