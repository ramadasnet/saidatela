// Cache the family's children for the dashboard and keep them fresh after edits.
import {defineStore} from "pinia"
import type {ChildSummary} from "~~/shared/types/api"

export const useChildrenStore = defineStore("children", {
    state: () => ({
        list: [] as ChildSummary[],
        loaded: false
    }),
    getters: {
        byId: (state) => (id: string) => state.list.find((child) => child.id === id)
    },
    actions: {
        // Load children once per session (force to refresh). On the server the request cookies must be forwarded.
        async load(force = false) {
            if (this.loaded && !force) {
                return
            }
            const url: string = "/api/children"
            if (import.meta.server) {
                const requestFetch = useRequestFetch()
                this.list = await requestFetch<ChildSummary[]>(url)
            } else {
                this.list = await api<ChildSummary[]>(url)
            }
            this.loaded = true
        },
        // Replace one child after a mutation returned its fresh payload.
        upsert(child: ChildSummary) {
            const index = this.list.findIndex((entry) => entry.id === child.id)
            if (index === -1) {
                this.list.push(child)
            } else {
                this.list.splice(index, 1, child)
            }
        },
        remove(id: string) {
            this.list = this.list.filter((child) => child.id !== id)
        }
    }
})
