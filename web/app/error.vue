<template>
    <NuxtLayout name="default">
        <div class="shell page-shell">
            <div class="page-heading">
                <p class="eyebrow">{{ notFound ? "404" : "Error" }}</p>
                <h1 style="font-size: clamp(2rem, 4vw, 3rem)">{{ notFound ? "Page not found" : "Something went wrong" }}</h1>
                <p>{{ notFound ? "The page you are looking for does not exist or has moved." : "An unexpected error occurred. Please try again." }}</p>
            </div>
            <div class="row">
                <button class="button button-primary" type="button" @click="goHome">Back to home</button>
                <NuxtLink v-if="!notFound" class="button" to="/support">Contact support</NuxtLink>
            </div>
        </div>
    </NuxtLayout>
</template>

<script setup lang="ts">
// Fallback page for unknown routes and unexpected errors.
import type {NuxtError} from "#app"

const props = defineProps<{error: NuxtError}>()
const notFound = computed(() => props.error?.statusCode === 404)
useSeoMeta({title: () => (notFound.value ? "Page not found" : "Something went wrong")})

// Drop the error state and return to the landing page.
function goHome() {
    clearError({redirect: "/"})
}
</script>
