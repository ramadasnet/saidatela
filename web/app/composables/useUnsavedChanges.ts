// Guard against losing unsaved settings when navigating away, switching tabs, or closing the browser tab.
import {onScopeDispose, readonly, shallowRef, type Ref} from "vue"

export type UnsavedDecision = "save" | "discard" | "cancel"

interface UnsavedEntry {
    dirty: Readonly<Ref<boolean>>
    save: () => Promise<boolean> | boolean
    reset: () => void
}

interface PendingPrompt {
    saving: boolean
    resolve: (allowLeave: boolean) => void
}

// Client-only UI state, safe at module level just like `useConfirm`.
const entries = new Set<UnsavedEntry>()
const pending = shallowRef<PendingPrompt | null>(null)

// Register a form's dirty state, save callback, and reset callback for the lifetime of the current Vue effect scope.
// Skipped during SSR: Vue's server renderer does not dispose component scopes, so registering there would leak entries.
export function registerUnsavedForm(dirty: Readonly<Ref<boolean>>, save: () => Promise<boolean> | boolean, reset: () => void) {
    if (import.meta.server) {
        return
    }
    const entry: UnsavedEntry = {dirty, save, reset}
    entries.add(entry)
    onScopeDispose(() => {
        entries.delete(entry)
    })
}

export function hasUnsavedChanges(): boolean {
    for (const entry of entries) {
        if (entry.dirty.value) {
            return true
        }
    }
    return false
}

export function useUnsavedChanges() {
    function confirmLeave(): Promise<boolean> {
        if (!hasUnsavedChanges()) {
            return Promise.resolve(true)
        }
        if (pending.value) {
            return Promise.resolve(false)
        }
        return new Promise((resolve) => {
            pending.value = {saving: false, resolve}
        })
    }

    async function decide(choice: UnsavedDecision) {
        const current = pending.value
        if (!current || current.saving) {
            return
        }
        if (choice === "cancel") {
            pending.value = null
            current.resolve(false)
            return
        }
        if (choice === "discard") {
            for (const entry of entries) {
                if (entry.dirty.value) {
                    entry.reset()
                }
            }
            pending.value = null
            current.resolve(true)
            return
        }
        pending.value = {...current, saving: true}
        const dirtyEntries = [...entries].filter((entry) => entry.dirty.value)
        let allSaved = true
        for (const entry of dirtyEntries) {
            try {
                const ok = await entry.save()
                if (!ok) {
                    allSaved = false
                }
            } catch {
                allSaved = false
            }
        }
        pending.value = null
        current.resolve(allSaved && !hasUnsavedChanges())
    }

    return {pending: readonly(pending), hasUnsavedChanges, confirmLeave, decide}
}
