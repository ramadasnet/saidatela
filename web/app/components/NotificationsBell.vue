<script setup lang="ts">
// Bell menu with the latest unread family notifications (guardian code pauses, pairing, plan changes).
import {Bell} from "lucide-vue-next"
import type {DashboardNotification} from "~~/shared/types/api"

const {t, timeAgo, locale} = useI18n()
const route = useRoute()
const open = ref(false)
// Only unread ones are fetched, so read notifications never push older unread ones out of the list.
// The notifications page refreshes this key after marking its notifications as read.
const {data, refresh} = await useFetch<DashboardNotification[]>("/api/notifications", {query: {unread: "true", limit: 100}, key: "notifications", default: () => [], server: false, lazy: true})
watch(locale, () => refresh())
const unreadList = computed(() => (data.value ?? []).filter((notification) => !notification.readAt))
const unread = computed(() => unreadList.value.length)
// What the open menu shows: kept while it is open, so items marked read do not disappear under the reader.
const shown = ref<DashboardNotification[]>([])
// Unread notifications left for the notifications page.
const more = ref(0)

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
watch(
    () => route.fullPath,
    () => (open.value = false)
)

// Opening the menu shows up to 3 unread notifications and marks only those as read.
async function toggle() {
    open.value = !open.value
    if (!open.value) {
        return
    }
    shown.value = unreadList.value.slice(0, 3)
    more.value = unread.value - shown.value.length
    if (shown.value.length) {
        await api("/api/notifications/read", {method: "POST", body: {ids: shown.value.map((notification) => notification.id)}})
        await refresh()
    }
}
</script>

<template>
    <div ref="root" style="position: relative">
        <button class="icon-button" type="button" :title="t('dashboard.notifications.title')" :aria-label="t('dashboard.notifications.title')" @click="toggle" :aria-expanded="open">
            <Bell :size="18" />
            <span v-if="unread" class="bell-count">{{ unread >= 100 ? "99+" : unread }}</span>
        </button>
        <div v-if="open" class="notification-menu">
            <header>{{ t("dashboard.notifications.title") }}</header>
            <p v-if="!shown.length" class="muted notification-note">{{ t("dashboard.notifications.noUnread") }}</p>
            <div v-for="notification in shown" :key="notification.id" class="notification-item unread">
                <strong>{{ notification.title }}</strong>
                <span>{{ notification.message }}</span>
                <time :datetime="notification.createdAt">{{ timeAgo(notification.createdAt) }}</time>
            </div>
            <footer>
                <NuxtLink class="button button-small button-block" to="/dashboard/notifications">{{ more > 0 ? t("dashboard.notifications.viewMoreUnread", {count: more}) : t("dashboard.notifications.viewMore") }}</NuxtLink>
            </footer>
        </div>
    </div>
</template>
