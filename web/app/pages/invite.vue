<script setup lang="ts">
// Landing page for family invitations: accept when signed in, otherwise send to login.
useSeoMeta({title: "Invitation"})

const route = useRoute()
const auth = useAuthStore()
const token = typeof route.query.token === "string" ? route.query.token : ""
const {busy, error, success, run} = useApiAction()

async function accept() {
    const result = await run(() => api<{familyId: string}>("/api/family/invites/accept", {method: "POST", body: {token}}), "You joined the family.")
    if (result) {
        useChildrenStore().loaded = false
        await navigateTo("/dashboard/family")
    }
}
</script>

<template>
    <div class="shell page-shell" style="max-width: 560px">
        <div class="card stack">
            <h2>Family invitation</h2>
            <p v-if="!token" class="alert alert-error">This invitation link is missing its token.</p>
            <template v-else-if="auth.user">
                <p class="muted">Accept the invitation to manage the inviting family together with the other parents. Your own family must be empty (no children or other parents) to join.</p>
                <p v-if="error" class="alert alert-error">{{ error }}</p>
                <p v-if="success" class="alert alert-success">{{ success }}</p>
                <button class="button button-primary" type="button" :disabled="busy" @click="accept">Accept invitation</button>
            </template>
            <template v-else>
                <p class="muted">Sign in with the email address the invitation was sent to and it will be accepted automatically.</p>
                <NuxtLink class="button button-primary" :to="`/login?invite=${encodeURIComponent(token)}&redirect=/dashboard/family`">Sign in to accept</NuxtLink>
            </template>
        </div>
    </div>
</template>
