<script setup lang="ts">
// All family notifications, read and unread, newest first. Opening the page marks the loaded ones as read.
import type {DashboardNotification} from "~~/shared/types/api"

definePageMeta({layout: "dashboard", middleware: "auth"})
const {t, timeAgo, dateTime, locale} = useI18n()
useSeoMeta({title: () => t("dashboard.notifications.title")})

const pageSize = 50
const items = ref<DashboardNotification[]>([])
const hasMore = ref(false)
const loaded = ref(false)
const {busy, error, run} = useApiAction()

async function load(reset = false) {
    const last = reset ? undefined : items.value.at(-1)
    const page = await run(() => api<DashboardNotification[]>("/api/notifications", {query: {limit: pageSize, before: last?.createdAt, beforeId: last?.id}}))
    if (!page) {
        return
    }
    items.value = reset ? page : [...items.value, ...page]
    hasMore.value = page.length === pageSize
    loaded.value = true
    const unread = page.filter((notification) => !notification.readAt).map((notification) => notification.id)
    if (unread.length) {
        await run(() => api("/api/notifications/read", {method: "POST", body: {ids: unread}}))
        await refreshNuxtData("notifications")
    }
}
onMounted(() => load(true))
watch(locale, () => load(true))
</script>

<template>
    <div>
        <div class="page-heading">
            <p class="eyebrow">{{ t("dashboard.notifications.eyebrow") }}</p>
            <h2>{{ t("dashboard.notifications.title") }}</h2>
        </div>
        <p v-if="error" class="alert alert-error" style="margin-bottom: 20px">{{ error }}</p>
        <div v-if="loaded && !items.length" class="empty">{{ t("dashboard.notifications.empty") }}</div>
        <div v-else-if="items.length" class="card">
            <div v-for="notification in items" :key="notification.id" class="notification-item" :class="{unread: !notification.readAt}">
                <strong>{{ notification.title }}</strong>
                <span>{{ notification.message }}</span>
                <time :datetime="notification.createdAt" :title="dateTime(notification.createdAt)">{{ timeAgo(notification.createdAt) }}</time>
            </div>
            <div v-if="hasMore" class="notification-more">
                <button class="button button-small" type="button" :disabled="busy" @click="load()">{{ t("dashboard.notifications.loadMore") }}</button>
            </div>
        </div>
    </div>
</template>
