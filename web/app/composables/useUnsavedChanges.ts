// Guard against losing unsaved settings when navigating away, switching tabs, or closing the browser tab.
import {onScopeDispose, readonly, shallowReactive, shallowRef, type Ref} from "vue"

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
    error?: Readonly<Ref<string>>
}

interface PendingPrompt {
    saving: boolean
    resolve: (allowLeave: boolean) => void
}

// Client-only UI state, safe at module level just like `useConfirm`. Reactive so the save bar follows registrations.
const entries = shallowReactive(new Set<UnsavedEntry>())
const pending = shallowRef<PendingPrompt | null>(null)
const saving = shallowRef(false)

// Register a form's dirty state, save callback, and reset callback for the lifetime of the current Vue effect scope.
// Pass the form element so saving runs its native validation (`required`, `maxlength`...), and the form's
// error message so the save bar can show why a save failed.
// Skipped during SSR: Vue's server renderer does not dispose component scopes, so registering there would leak entries.
export function registerUnsavedForm(dirty: Readonly<Ref<boolean>>, save: () => Promise<boolean> | boolean, reset: () => void, form?: Readonly<Ref<ValidatableForm | null | undefined>>, error?: Readonly<Ref<string>>) {
    if (import.meta.server) {
        return
    }
    const entry: UnsavedEntry = {dirty, save, reset, form, error}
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

    // Save every dirty form, one after the other, with the first error message of a form that failed (may be empty).
    async function saveAll(): Promise<{ok: boolean; error: string}> {
        if (saving.value) {
            return {ok: false, error: ""}
        }
        saving.value = true
        let ok = true
        let error = ""
        try {
            for (const entry of [...entries].filter((item) => item.dirty.value)) {
                const form = entry.form?.value
                let saved = false
                if (form && !form.checkValidity()) {
                    form.reportValidity()
                } else {
                    try {
                        saved = await entry.save()
                    } catch {
                        saved = false
                    }
                }
                if (!saved) {
                    ok = false
                    error ||= entry.error?.value ?? ""
                }
            }
        } finally {
            saving.value = false
        }
        return {ok: ok && !hasUnsavedChanges(), error}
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
        const {ok} = await saveAll()
        pending.value = null
        current.resolve(ok)
    }

    return {pending: readonly(pending), saving: readonly(saving), hasUnsavedChanges, confirmLeave, decide, saveAll}
}
