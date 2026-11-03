// Translation helpers of the active language: `t`, `locale`, `setLocale` and locale aware formatters.
export function useI18n() {
    return useNuxtApp().$i18n
}
