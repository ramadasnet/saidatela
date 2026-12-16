<script setup lang="ts">
// Parents login: Google, Microsoft, Apple or email magic link. After leaving the app lock, email link only.
import {ArrowRight, Check, Mail} from "lucide-vue-next"

definePageMeta({
    middleware: (to) => {
        const auth = useAuthStore()
        if (auth.user) {
            return navigateTo("/dashboard")
        }
        // A locked session unlocks, or leaves for email sign in, from the lock screen: signing in here would replace it.
        if (auth.appLockEnabled) {
            return navigateTo(appUnlockPath(appUnlockTarget(to.query.redirect)), {replace: true})
        }
    }
})

const {t} = useI18n()
useSeoMeta({title: () => t("site.login.seoTitle")})

const config = useRuntimeConfig()
// Which login methods are configured is resolved per request: build time config misses secrets
// loaded into the environment at runtime (Infisical). The baked values stay as the fallback.
const {data: flags} = await useFetch("/api/auth/providers", {
    default: () => ({
        googleLogin: config.public.googleLogin,
        microsoftLogin: config.public.microsoftLogin,
        appleLogin: config.public.appleLogin,
        magicLinkLogin: config.public.magicLinkLogin,
        appLockRecovery: false
    })
})
const route = useRoute()
const redirect = computed(() => (typeof route.query.redirect === "string" ? route.query.redirect : "/dashboard"))
const invite = computed(() => (typeof route.query.invite === "string" ? route.query.invite : undefined))
// The server also refuses provider sign in for this browser after an app lock recovery (see /api/auth/providers).
const recovery = computed(() => flags.value.magicLinkLogin && (flags.value.appLockRecovery || route.query.recovery === "1"))
const providers = computed(() => ({
    google: flags.value.googleLogin && !recovery.value,
    microsoft: flags.value.microsoftLogin && !recovery.value,
    apple: flags.value.appleLogin && !recovery.value
}))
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
    await run(() => api<{sent: boolean}>("/api/auth/magic-link", {method: "POST", body: {email: email.value, redirect: redirect.value, invite: invite.value, timezone: timezone.value}}), t("site.login.linkSent"))
}
</script>

<template>
    <div class="shell page-shell">
        <div class="auth-layout">
            <section>
                <p class="eyebrow">{{ t("site.login.eyebrow") }}</p>
                <h1>
                    {{ t("site.login.titleLead") }} <em>{{ t("site.login.titleEmphasis") }}</em> {{ t("site.login.titleTail") }}
                </h1>
                <p class="muted" style="font-size: 1.05rem; max-width: 520px">{{ t("site.login.intro") }}</p>
                <ul class="auth-points">
                    <li><Check :size="16" /> {{ t("site.login.providers") }}</li>
                    <li><Check :size="16" /> {{ t("site.login.sameEmail") }}</li>
                    <li><Check :size="16" /> {{ t("site.login.free") }}</li>
                </ul>
            </section>
            <section class="card">
                <div class="alerts" v-if="route.query.error || invite || recovery">
                    <p v-if="recovery" class="alert alert-info">{{ t("site.login.recoveryNotice") }}</p>
                    <p v-if="invite" class="alert alert-info">{{ t("site.login.inviteNotice") }}</p>
                    <p v-if="route.query.error" class="alert alert-error">{{ route.query.error }}</p>
                </div>
                <div class="login-list">
                    <a v-if="providers.google" class="login-option" :href="providerUrl('google')">
                        <span class="provider-mark">
                            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                                <path fill="#4285F4" d="M23.5 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.65z" />
                                <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3a7.2 7.2 0 0 1-10.73-3.78H1.32v3.1A12 12 0 0 0 12 24z" />
                                <path fill="#FBBC05" d="M5.33 14.32a7.2 7.2 0 0 1 0-4.63V6.58H1.32a12 12 0 0 0 0 10.84l4.01-3.1z" />
                                <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.6 4.59 1.8l3.44-3.44A11.97 11.97 0 0 0 1.32 6.58l4.01 3.1A7.15 7.15 0 0 1 12 4.78z" />
                            </svg>
                        </span>
                        <span>{{ t("site.login.continueWith", {provider: "Google"}) }}</span>
                        <ArrowRight :size="17" />
                    </a>
                    <a v-if="providers.microsoft" class="login-option" :href="providerUrl('microsoft')">
                        <span class="provider-mark">
                            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                                <path fill="#F25022" d="M1 1h10.5v10.5H1z" />
                                <path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z" />
                                <path fill="#00A4EF" d="M1 12.5h10.5V23H1z" />
                                <path fill="#FFB900" d="M12.5 12.5H23V23H12.5z" />
                            </svg>
                        </span>
                        <span>{{ t("site.login.continueWith", {provider: "Microsoft"}) }}</span>
                        <ArrowRight :size="17" />
                    </a>
                    <a v-if="providers.apple" class="login-option" :href="providerUrl('apple')">
                        <span class="provider-mark">
                            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                                <path
                                    fill="currentColor"
                                    d="M16.37 12.74c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.47.83-.72 0-1.82-.81-3-.79a4.43 4.43 0 0 0-3.74 2.28c-1.6 2.77-.41 6.86 1.15 9.1.76 1.1 1.67 2.33 2.85 2.29 1.15-.05 1.58-.74 2.96-.74 1.39 0 1.77.74 2.98.72 1.23-.02 2.01-1.12 2.76-2.22a9.9 9.9 0 0 0 1.25-2.57 3.98 3.98 0 0 1-2.38-3.64zM14.1 5.98c.63-.77 1.06-1.83.94-2.89-.91.04-2.01.61-2.66 1.37-.58.67-1.1 1.76-.96 2.8 1.01.08 2.05-.52 2.68-1.28z"
                                />
                            </svg>
                        </span>
                        <span>{{ t("site.login.continueWith", {provider: "Apple"}) }}</span>
                        <ArrowRight :size="17" />
                    </a>
                </div>
                <template v-if="flags.magicLinkLogin">
                    <div v-if="providers.google || providers.microsoft || providers.apple" class="divider">{{ t("site.login.orEmail") }}</div>
                    <form class="stack" @submit.prevent="sendLink">
                        <label class="field">
                            {{ t("site.login.email") }}
                            <input v-model="email" class="input" type="email" required autocomplete="email" :placeholder="t('site.login.emailPlaceholder')" />
                        </label>
                        <button class="button button-primary button-large" type="submit" :disabled="busy || !email"><Mail :size="17" /> {{ t("site.login.sendLink") }}</button>
                        <p v-if="success" class="alert alert-success">{{ success }}</p>
                        <p v-if="error" class="alert alert-error">{{ error }}</p>
                    </form>
                </template>
                <p v-if="!flags.googleLogin && !flags.microsoftLogin && !flags.appleLogin && !flags.magicLinkLogin" class="alert alert-warn">{{ t("site.login.noMethods") }}</p>
            </section>
        </div>
    </div>
</template>
