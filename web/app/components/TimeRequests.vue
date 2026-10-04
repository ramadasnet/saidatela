<script setup lang="ts">
// Pending extra-time requests from the block screen, with one-click approve / deny.
// A request can only be decided once: the server answers 409 when the other parent was first.
import {Check, X} from "lucide-vue-next"
import type {ChildSummary, TimeRequestSummary} from "~~/shared/types/api"

const props = defineProps<{childId?: string}>()
const emit = defineEmits<{changed: []}>()
const children = useChildrenStore()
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
    const updated = await run(() => api<TimeRequestSummary>(`/api/time-requests/${request.id}/${action}`, {method: "POST"}), action === "approve" ? `Approved ${request.minutes} minutes.` : "Request denied.")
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
    <div v-if="data?.length" class="card">
        <div class="card-header">
            <h3>Extra-time requests</h3>
            <span class="muted">{{ data.length }} pending</span>
        </div>
        <ul class="timeline">
            <li v-for="request in data" :key="request.id">
                <div>
                    <div>
                        <strong v-if="request.childName">{{ request.childName }} · </strong>
                        <span>Asks for {{ request.minutes }} more minutes</span>
                        <span v-if="request.deviceName" class="muted"> · {{ request.deviceName }}</span>
                    </div>
                    <time :datetime="request.createdAt">{{ formatDateTime(request.createdAt) }}</time>
                </div>
                <div class="row" style="gap: 8px">
                    <button class="button button-primary" type="button" :disabled="busy" @click="decide(request, 'approve')"><Check :size="15" /> Approve</button>
                    <button class="button" type="button" :disabled="busy" @click="decide(request, 'deny')"><X :size="15" /> Deny</button>
                </div>
            </li>
        </ul>
        <p v-if="success" class="alert alert-success">{{ success }}</p>
        <p v-if="error" class="alert alert-error">{{ error }}</p>
    </div>
</template>
