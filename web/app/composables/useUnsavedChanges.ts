// Guard against losing unsaved settings when navigating away, switching tabs, or closing the browser tab.
import {onScopeDispose, readonly, shallowRef, type Ref} from "vue"

export type UnsavedDecision = "save" | "discard" | "cancel"

// Minimal shape of the HTML form element, so native constraints (`required`, `maxlength`...) also guard Save and leave.
interface ValidatableForm {
    checkValidity: () => boolean
    reportValidity: () => boolean
}

interface UnsavedEntry {
    dirty: Readonly<Ref<boolean>>
    save: () => Promise<boolean> | boolean
    reset: () => void
    form?: Readonly<Ref<ValidatableForm | null | undefined>>
}

interface PendingPrompt {
    saving: boolean
    resolve: (allowLeave: boolean) => void
}

// Client-only UI state, safe at module level just like `useConfirm`.
const entries = new Set<UnsavedEntry>()
const pending = shallowRef<PendingPrompt | null>(null)

// Register a form's dirty state, save callback, and reset callback for the lifetime of the current Vue effect scope.
// Pass the form element so "Save" in the leave dialog runs the same native validation as the form's own submit button.
// Skipped during SSR: Vue's server renderer does not dispose component scopes, so registering there would leak entries.
export function registerUnsavedForm(dirty: Readonly<Ref<boolean>>, save: () => Promise<boolean> | boolean, reset: () => void, form?: Readonly<Ref<ValidatableForm | null | undefined>>) {
    if (import.meta.server) {
        return
    }
    const entry: UnsavedEntry = {dirty, save, reset, form}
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
            const form = entry.form?.value
            if (form && !form.checkValidity()) {
                form.reportValidity()
                allSaved = false
                continue
            }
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
