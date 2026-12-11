// The family summary shared by the dashboard layout and its pages under one key: a single request and one reactive copy.
import type {FamilySummary} from "~~/shared/types/api"

export function useFamily() {
    const auth = useAuthStore()
    return useFetch<FamilySummary>("/api/family", {
        key: `family:${auth.user?.id ?? "anonymous"}`,
        immediate: Boolean(auth.user),
        getCachedData: (key, app, {cause}) => (cause === "initial" && (import.meta.server || app.isHydrating) ? app.payload.data[key] : undefined)
    })
}
