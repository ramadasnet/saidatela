/**
 * Keeps list filters and the page number in the URL query, so filtered views can be linked and survive navigation.
 * @param keys Filter names read from and written to the query string.
 */
export function useListQuery<K extends string>(keys: readonly K[]) {
    const route = useRoute()
    const read = (key: string) => (typeof route.query[key] === "string" ? (route.query[key] as string) : "")
    const filters = computed(() => Object.fromEntries(keys.map((key) => [key, read(key)])) as Record<K, string>)
    const page = computed(() => Math.max(1, Math.floor(Number(read("page"))) || 1))
    // Query sent to the API: empty filters are left out.
    const apiQuery = computed(() => ({...clean(filters.value), page: page.value}))

    /** Applies filter changes (resetting to page 1) or a page change. */
    function update(changes: Partial<Record<K | "page", string | number>>) {
        const next: Record<string, string | number> = {...filters.value, page: "page" in changes ? (changes.page ?? 1) : 1, ...changes}
        if (next.page === 1) delete next.page
        return navigateTo({query: clean(next)}, {replace: true})
    }

    return {filters, page, apiQuery, update}
}

function clean(values: Record<string, string | number | undefined>) {
    return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined)) as Record<string, string | number>
}
