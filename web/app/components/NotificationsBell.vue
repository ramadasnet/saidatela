<script setup lang="ts">
// Bell menu with the family notifications (guardian code pauses, pairing, plan changes).
import {Bell} from "lucide-vue-next"
import type {DashboardNotification} from "~~/shared/types/api"

const {t, timeAgo, locale} = useI18n()
const open = ref(false)
const {data, refresh} = await useFetch<DashboardNotification[]>("/api/notifications", {default: () => [], server: false, lazy: true})
watch(locale, () => refresh())
const unread = computed(() => (data.value ?? []).filter((notification) => !notification.readAt).length)

// Refresh periodically so pause alerts show up while the dashboard is open.
let timer: ReturnType<typeof setInterval> | undefined
const root = ref<HTMLElement | null>(null)
function onOutside(event: MouseEvent) {
    if (open.value && root.value && !root.value.contains(event.target as Node)) {
        open.value = false
    }
}
onMounted(() => {
    timer = setInterval(() => refresh(), 60_000)
    document.addEventListener("click", onOutside)
})
onBeforeUnmount(() => {
    clearInterval(timer)
    document.removeEventListener("click", onOutside)
})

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
    <div ref="root" style="position: relative">
        <button class="icon-button" type="button" :title="t('dashboard.notifications.title')" :aria-label="t('dashboard.notifications.title')" @click="toggle" :aria-expanded="open">
            <Bell :size="18" />
            <span v-if="unread" class="bell-count">{{ unread }}</span>
        </button>
        <div v-if="open" class="notification-menu">
            <header>{{ t("dashboard.notifications.title") }}</header>
            <p v-if="!data?.length" class="muted" style="margin: 4px 12px 12px; font-size: 0.88rem">{{ t("dashboard.notifications.empty") }}</p>
            <div v-for="notification in data" :key="notification.id" class="notification-item" :class="{unread: !notification.readAt}">
                <strong>{{ notification.title }}</strong>
                <span>{{ notification.message }}</span>
                <time :datetime="notification.createdAt">{{ timeAgo(notification.createdAt) }}</time>
            </div>
        </div>
    </div>
</template>
