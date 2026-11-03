<script setup lang="ts">
// Landing page for family invitations: accept when signed in, otherwise send to login.
const {t} = useI18n()
useSeoMeta({title: () => t("site.invite.seoTitle")})

const route = useRoute()
const auth = useAuthStore()
const token = typeof route.query.token === "string" ? route.query.token : ""
const {busy, error, success, run} = useApiAction()

async function accept() {
    const result = await run(() => api<{familyId: string}>("/api/family/invites/accept", {method: "POST", body: {token}}), t("site.invite.joined"))
    if (result) {
        useChildrenStore().loaded = false
        await navigateTo("/dashboard/family")
    }
}
</script>

<template>
    <div class="shell page-shell" style="max-width: 560px">
        <div class="card stack">
            <h2>{{ t("site.invite.title") }}</h2>
            <p v-if="!token" class="alert alert-error">{{ t("site.invite.missingToken") }}</p>
            <template v-else-if="auth.user">
                <p class="muted">{{ t("site.invite.acceptText") }}</p>
                <p v-if="error" class="alert alert-error">{{ error }}</p>
                <p v-if="success" class="alert alert-success">{{ success }}</p>
                <button class="button button-primary" type="button" :disabled="busy" @click="accept">{{ t("site.invite.accept") }}</button>
            </template>
            <template v-else>
                <p class="muted">{{ t("site.invite.signInText") }}</p>
                <NuxtLink class="button button-primary" :to="`/login?invite=${encodeURIComponent(token)}&redirect=/dashboard/family`">{{ t("site.invite.signIn") }}</NuxtLink>
            </template>
        </div>
    </div>
</template>
