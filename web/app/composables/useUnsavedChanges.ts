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
    scope?: Readonly<Ref<string>>
}

interface PendingPrompt {
    saving: boolean
    resolve: (allowLeave: boolean) => void
}

interface SaveResult {
    ok: boolean
    canLeave: boolean
    error: string
}

// Client-only UI state, safe at module level just like `useConfirm`. Reactive so the save bar follows registrations.
const entries = shallowReactive(new Set<UnsavedEntry>())
const pending = shallowRef<PendingPrompt | null>(null)
const saving = shallowRef(false)
let activeSave: Promise<SaveResult> | null = null
const discardedDuringSave = new Set<UnsavedEntry>()

// Register a form's dirty state, save callback, and reset callback for the lifetime of the current Vue effect scope.
// Pass the form element so saving runs its native validation (`required`, `maxlength`...), and the form's
// error message so the save bar can show why a save failed.
// Skipped during SSR: Vue's server renderer does not dispose component scopes, so registering there would leak entries.
export function registerUnsavedForm(dirty: Readonly<Ref<boolean>>, save: () => Promise<boolean> | boolean, reset: () => void, form?: Readonly<Ref<ValidatableForm | null | undefined>>, error?: Readonly<Ref<string>>, scope?: Readonly<Ref<string>>) {
    if (import.meta.server) {
        return
    }
    const entry: UnsavedEntry = {dirty, save, reset, form, error, scope}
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

    // Share one save operation across the bar and leave prompt. Scope snapshots keep reused forms bound to their original record.
    function saveAll(): Promise<SaveResult> {
        if (activeSave) {
            return activeSave
        }
        saving.value = true
        const dirtyEntries = [...entries].filter((entry) => entry.dirty.value).map((entry) => ({entry, scope: entry.scope?.value}))
        const operation = Promise.resolve()
            .then(async () => {
                let ok = true
                let error = ""
                for (const {entry, scope} of dirtyEntries) {
                    if (discardedDuringSave.has(entry) || (entry.scope && entry.scope.value !== scope)) {
                        continue
                    }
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
                return {ok, canLeave: ok && !hasUnsavedChanges(), error}
            })
            .finally(() => {
                saving.value = false
                discardedDuringSave.clear()
                if (activeSave === operation) {
                    activeSave = null
                }
            })
        activeSave = operation
        return operation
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
        pending.value = {...current, saving: true}
        if (choice === "discard") {
            // A save already running cannot be stopped, but the forms it still has queued must not be submitted.
            if (activeSave) {
                for (const entry of entries) {
                    if (entry.dirty.value) {
                        discardedDuringSave.add(entry)
                    }
                }
                await activeSave
            }
            for (const entry of entries) {
                if (entry.dirty.value) {
                    entry.reset()
                }
            }
            pending.value = null
            current.resolve(true)
            return
        }
        // Wait for a save already running, then save whatever it did not cover.
        await activeSave
        const {canLeave} = await saveAll()
        pending.value = null
        current.resolve(canLeave)
    }

    return {pending: readonly(pending), saving: readonly(saving), hasUnsavedChanges, confirmLeave, decide, saveAll}
}
