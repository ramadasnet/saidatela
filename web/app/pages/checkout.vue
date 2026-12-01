<script setup lang="ts">
// Paddle payment page: Paddle links here with the transaction in `_ptxn`, which Paddle.js opens as an overlay.
import type {PlansResponse} from "~~/shared/types/api"

interface PaddleJs {
    Environment: {set: (environment: "sandbox") => void}
    Initialize: (options: {token: string; eventCallback: (event: {name?: string}) => void; checkout: {settings: Record<string, unknown>}}) => void
}

const {t, locale} = useI18n()
const route = useRoute()
useSeoMeta({title: () => t("site.checkout.title"), robots: "noindex"})

const failed = ref(false)

// Load Paddle.js, which must always come from Paddle's CDN.
function loadPaddle(): Promise<PaddleJs> {
    const loaded = () => (window as unknown as {Paddle?: PaddleJs}).Paddle
    return new Promise((resolve, reject) => {
        const script = document.createElement("script")
        script.src = "https://cdn.paddle.com/paddle/v2/paddle.js"
        script.onload = () => (loaded() ? resolve(loaded()!) : reject(new Error("Paddle.js did not load")))
        script.onerror = () => reject(new Error("Paddle.js did not load"))
        document.head.appendChild(script)
    })
}

onMounted(async () => {
    if (!route.query._ptxn) {
        failed.value = true
        return
    }
    try {
        const [{paddle}, sdk] = await Promise.all([api<PlansResponse>("/api/plans"), loadPaddle()])
        if (!paddle?.clientToken) {
            throw new Error("Billing is not configured")
        }
        if (paddle.environment === "sandbox") {
            sdk.Environment.set("sandbox")
        }
        let completed = false
        sdk.Initialize({
            token: paddle.clientToken,
            eventCallback: ({name}) => {
                completed ||= name === "checkout.completed"
                if (name === "checkout.error") {
                    failed.value = true
                } else if (name === "checkout.closed" && !completed) {
                    navigateTo("/pricing")
                }
            },
            checkout: {settings: {displayMode: "overlay", theme: "light", locale: locale.value.startsWith("pt") ? "pt-BR" : locale.value, allowLogout: false, successUrl: `${window.location.origin}/dashboard/family?checkout=success`}}
        })
    } catch {
        failed.value = true
    }
})
</script>

<template>
    <div class="shell page-shell">
        <div class="page-heading">
            <h1 style="font-size: clamp(2rem, 4vw, 3rem)">{{ t("site.checkout.title") }}</h1>
            <p v-if="failed" class="alert alert-error" role="alert">{{ t("site.checkout.failed") }}</p>
            <p v-else role="status">{{ t("site.checkout.opening") }}</p>
        </div>
        <NuxtLink v-if="failed" class="button button-primary" to="/pricing">{{ t("site.checkout.back") }}</NuxtLink>
    </div>
</template>
