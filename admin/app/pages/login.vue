<script setup lang="ts">
// Google sign-in for allow-listed admins; the OAuth callback comes back here with ?error=<code> on failure.
import {ArrowUpRight, CircleAlert} from "lucide-vue-next"

definePageMeta({layout: false})
useHead({title: "Sign in · Saidatela Admin"})

const route = useRoute()
const messages: Record<string, string> = {
    denied: "This Google account is not allowed to use the admin. Sign in with an authorized account.",
    expired: "The sign-in took too long or was started in another tab. Please try again.",
    unconfigured: "Google sign-in is not configured for the admin yet.",
    failed: "Google sign-in failed. Please try again."
}
const error = computed(() => {
    const code = route.query.error
    return typeof code === "string" && code ? (messages[code] ?? messages.failed) : ""
})
</script>

<template>
    <main class="center-shell">
        <section class="center-card" aria-labelledby="login-title">
            <BrandMark />
            <p class="eyebrow">Saidatela administration</p>
            <h1 id="login-title">Sign in</h1>
            <p class="muted">Authorized staff only. Every change is recorded in the audit log.</p>
            <p v-if="error" class="notice error" role="alert">
                <CircleAlert :size="18" aria-hidden="true" /><span>{{ error }}</span>
            </p>
            <a class="button primary" href="/api/auth/google">Sign in with Google<ArrowUpRight :size="18" aria-hidden="true" /></a>
        </section>
    </main>
</template>
