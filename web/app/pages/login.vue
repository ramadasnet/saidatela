<script setup lang="ts">
// Parents login: Google, Microsoft, Apple or email magic link.
import {ArrowRight, Mail} from "lucide-vue-next"

definePageMeta({
    middleware: () => {
        const user = useAuthStore().user
        if (user) {
            return navigateTo("/dashboard")
        }
    }
})

useSeoMeta({title: "Login"})

const config = useRuntimeConfig()
const route = useRoute()
const redirect = computed(() => (typeof route.query.redirect === "string" ? route.query.redirect : "/dashboard"))
const invite = computed(() => (typeof route.query.invite === "string" ? route.query.invite : undefined))
const email = ref("")
// Browser timezone, used for the family created on the first sign in (client only).
const timezone = ref<string>()
const {busy, error, success, run} = useApiAction()

onMounted(() => {
    timezone.value = Intl.DateTimeFormat().resolvedOptions().timeZone
})

// Build the social login URL with the redirect, invite and timezone carried along.
function providerUrl(provider: string): string {
    const params = new URLSearchParams({redirect: redirect.value})
    if (invite.value) {
        params.set("invite", invite.value)
    }
    if (timezone.value) {
        params.set("timezone", timezone.value)
    }
    return `/api/auth/${provider}?${params.toString()}`
}

async function sendLink() {
    await run(() => api<{sent: boolean}>("/api/auth/magic-link", {method: "POST", body: {email: email.value, redirect: redirect.value, invite: invite.value, timezone: timezone.value}}), "Check your inbox: we sent you a sign in link.")
}
</script>

<template>
    <div class="shell page-shell">
        <div class="auth-layout">
            <section>
                <p class="eyebrow">Parents</p>
                <h2>Sign in or create your account</h2>
                <p class="muted">
                    Use your Google, personal Microsoft or Apple account, or get a one time link by email. Accounts with the same email address sign in to the same parent account. No passwords to remember. The first sign in creates your family;
                    linked parents can join through an invitation.
                </p>
                <p v-if="invite" class="alert alert-info">You are accepting an invitation. Sign in with the email address the invitation was sent to.</p>
            </section>
            <section class="card">
                <p v-if="route.query.error" class="alert alert-error">{{ route.query.error }}</p>
                <div class="login-list">
                    <a v-if="config.public.googleLogin" class="login-option" :href="providerUrl('google')">
                        <span class="provider-mark provider-google">G</span>
                        <span>Continue with Google</span>
                        <ArrowRight :size="18" />
                    </a>
                    <a v-if="config.public.microsoftLogin" class="login-option" :href="providerUrl('microsoft')">
                        <span class="provider-mark provider-microsoft">M</span>
                        <span>Continue with Microsoft</span>
                        <ArrowRight :size="18" />
                    </a>
                    <a v-if="config.public.appleLogin" class="login-option" :href="providerUrl('apple')">
                        <span class="provider-mark provider-apple">A</span>
                        <span>Continue with Apple</span>
                        <ArrowRight :size="18" />
                    </a>
                </div>
                <template v-if="config.public.magicLinkLogin">
                    <div v-if="config.public.googleLogin || config.public.microsoftLogin || config.public.appleLogin" class="divider">or</div>
                    <form class="stack" @submit.prevent="sendLink">
                        <label class="field">
                            Email address
                            <input v-model="email" class="input" type="email" required autocomplete="email" placeholder="you@example.com" />
                        </label>
                        <button class="button button-primary" type="submit" :disabled="busy || !email"><Mail :size="17" /> Send me a sign in link</button>
                        <p v-if="success" class="alert alert-success">{{ success }}</p>
                        <p v-if="error" class="alert alert-error">{{ error }}</p>
                    </form>
                </template>
                <p v-if="!config.public.googleLogin && !config.public.microsoftLogin && !config.public.appleLogin && !config.public.magicLinkLogin" class="alert alert-warn">
                    No login method is configured yet. Set the Google, Microsoft or Apple client ids, or the SMTP password.
                </p>
            </section>
        </div>
    </div>
</template>
