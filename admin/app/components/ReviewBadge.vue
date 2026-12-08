<script setup lang="ts">
// Marks the app store review family wherever one of its users or its subscription is listed.
import {FlaskConical} from "lucide-vue-next"
</script>

<template>
    <span class="badge warn" title="App store review family: shared by store reviewers, plan not billed"><FlaskConical :size="12" aria-hidden="true" />App review</span>
</template>
