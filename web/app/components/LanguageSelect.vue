<script setup lang="ts">
// Language picker; the choice is kept in a cookie and, for signed-in parents, in the account.
// A listbox anchored to its trigger instead of a native select, whose popup lost its position after a switch.
import {Check, ChevronDown, Languages} from "lucide-vue-next"
import {localeNames, locales, type Locale} from "~~/shared/i18n"

const {locale, setLocale, t} = useI18n()
const id = useId()
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const list = ref<HTMLUListElement | null>(null)
const open = ref(false)
const active = ref(0)
const placement = ref({up: false, start: false})

async function show() {
    const rect = trigger.value?.getBoundingClientRect()
    if (rect) {
        // Open upwards near the bottom of the viewport, and align to the side with more room.
        const below = window.innerHeight - rect.bottom
        placement.value = {up: below < 160 && rect.top > below, start: rect.left + rect.width / 2 < window.innerWidth / 2}
    }
    active.value = Math.max(0, locales.indexOf(locale.value))
    open.value = true
    await nextTick()
    list.value?.focus()
}

function hide(restoreFocus = true) {
    open.value = false
    if (restoreFocus) {
        trigger.value?.focus()
    }
}

async function choose(code: Locale) {
    hide()
    if (code !== locale.value) {
        await setLocale(code)
    }
}

function onTriggerKeydown(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault()
        show()
    }
}

function onListKeydown(event: KeyboardEvent) {
    const last = locales.length - 1
    switch (event.key) {
        case "ArrowDown":
            active.value = active.value === last ? 0 : active.value + 1
            break
        case "ArrowUp":
            active.value = active.value === 0 ? last : active.value - 1
            break
        case "Home":
            active.value = 0
            break
        case "End":
            active.value = last
            break
        case "Enter":
        case " ":
            choose(locales[active.value]!)
            break
        case "Escape":
            hide()
            break
        case "Tab":
            hide(false)
            return
        default:
            return
    }
    event.preventDefault()
}

function onOutside(event: PointerEvent) {
    if (open.value && root.value && !root.value.contains(event.target as Node)) {
        hide(false)
    }
}
onMounted(() => document.addEventListener("pointerdown", onOutside))
onBeforeUnmount(() => document.removeEventListener("pointerdown", onOutside))
</script>

<template>
    <div ref="root" class="language-select" :class="{open}">
        <button
            ref="trigger"
            class="language-trigger"
            type="button"
            aria-haspopup="listbox"
            :aria-expanded="open"
            :aria-controls="open ? `${id}-list` : undefined"
            :aria-label="`${t('common.language')}: ${localeNames[locale]}`"
            @click="open ? hide() : show()"
            @keydown="onTriggerKeydown"
        >
            <Languages :size="16" aria-hidden="true" />
            <span :lang="locale">{{ localeNames[locale] }}</span>
            <ChevronDown class="chevron" :size="14" aria-hidden="true" />
        </button>
        <ul v-if="open" :id="`${id}-list`" ref="list" class="language-menu" :class="placement" role="listbox" tabindex="-1" :aria-label="t('common.language')" :aria-activedescendant="`${id}-${locales[active]}`" @keydown="onListKeydown">
            <li v-for="(code, index) in locales" :id="`${id}-${code}`" :key="code" role="option" :lang="code" :aria-selected="code === locale" :class="{active: index === active}" @click="choose(code)" @pointermove="active = index">
                {{ localeNames[code] }}
                <Check v-if="code === locale" :size="15" aria-hidden="true" />
            </li>
        </ul>
    </div>
</template>
