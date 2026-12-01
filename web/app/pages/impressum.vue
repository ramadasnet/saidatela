<script setup lang="ts">
// Impressum page, available only to visitors from Germany and Austria.
if (!useImpressum().value) {
    throw createError({statusCode: 404, statusMessage: "Page not found", fatal: true})
}
useSeoMeta({robots: "noindex"})
</script>

<template>
    <LegalDocument document="impressum" />
</template>
