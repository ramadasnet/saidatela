<script setup lang="ts">
// Fatal errors (session check failure, unknown pages) with a way back that re-checks the session.
import type {NuxtError} from "#app"

const props = defineProps<{error: NuxtError}>()
const message = computed(() => (props.error.statusCode === 404 ? "This page does not exist." : props.error.statusMessage || props.error.message || "Something went wrong."))

function retry() {
    useAdminSession().value = undefined
    clearError({redirect: props.error.statusCode === 404 ? "/" : useRoute().fullPath})
}
</script>

<template>
    <main class="center-shell">
        <section class="center-card" aria-labelledby="error-title">
            <BrandMark />
            <p class="eyebrow">Error {{ error.statusCode }}</p>
            <h1 id="error-title">{{ error.statusCode === 404 ? "Not found" : "Admin unavailable" }}</h1>
            <p class="muted" role="alert">{{ message }}</p>
            <button type="button" class="button primary" @click="retry">{{ error.statusCode === 404 ? "Go to the dashboard" : "Retry" }}</button>
        </section>
    </main>
</template>
