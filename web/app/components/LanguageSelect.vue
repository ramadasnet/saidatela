<script setup lang="ts">
// Language picker; the choice is kept in a cookie and, for signed-in parents, in the account.
import {Languages} from "lucide-vue-next"
import {localeNames, locales, type Locale} from "~~/shared/i18n"

const {locale, setLocale, t} = useI18n()
const id = useId()
</script>

<template>
    <span class="language-select">
        <label class="sr-only" :for="id">{{ t("common.language") }}</label>
        <Languages :size="16" aria-hidden="true" />
        <select :id="id" class="select compact" :value="locale" @change="setLocale(($event.target as HTMLSelectElement).value as Locale)">
            <option v-for="code in locales" :key="code" :value="code" :lang="code">{{ localeNames[code] }}</option>
        </select>
    </span>
</template>
