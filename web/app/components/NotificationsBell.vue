<script setup lang="ts">
// Bell menu with the family notifications (PIN unlocks, pairing, plan changes).
import {Bell} from "lucide-vue-next"
import type {DashboardNotification} from "~~/shared/types/api"

const open = ref(false)
const {data, refresh} = await useFetch<DashboardNotification[]>("/api/notifications", {default: () => [], server: false, lazy: true})
const unread = computed(() => (data.value ?? []).filter((notification) => !notification.readAt).length)

// Refresh periodically so PIN unlock alerts show up while the dashboard is open.
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
    timer = setInterval(() => refresh(), 60_000)
})
onBeforeUnmount(() => clearInterval(timer))

// Opening the menu marks everything as read.
async function toggle() {
    open.value = !open.value
    if (open.value && unread.value > 0) {
        await api("/api/notifications/read", {method: "POST"})
        await refresh()
    }
}
</script>

<template>
    <div style="position: relative">
        <button class="icon-button" type="button" title="Notifications" aria-label="Notifications" @click="toggle">
            <Bell :size="18" />
            <span v-if="unread" class="bell-count">{{ unread }}</span>
        </button>
        <div v-if="open" class="notification-menu">
            <p v-if="!data?.length" class="muted" style="margin: 8px">No notifications yet.</p>
            <div v-for="notification in data" :key="notification.id" class="notification-item" :class="{unread: !notification.readAt}">
                <strong>{{ notification.title }}</strong>
                <span>{{ notification.message }}</span>
                <br />
                <time :datetime="notification.createdAt">{{ timeAgo(notification.createdAt) }}</time>
            </div>
        </div>
    </div>
</template>
