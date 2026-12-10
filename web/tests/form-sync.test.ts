// Switching the edited record must discard a dirty form instead of saving it onto the new record.
import {describe, expect, test} from "bun:test"
import {effectScope} from "vue"
import {useFormSync} from "../app/composables/useFormSync"
import {hasUnsavedChanges, registerUnsavedForm, useUnsavedChanges} from "../app/composables/useUnsavedChanges"

describe("useFormSync", () => {
    test("reset adopts the new source and clears the dirty flag", () => {
        let name = "Ada"
        const {form, dirty, reset} = useFormSync(() => ({name}))
        form.value.name = "edited"
        expect(dirty.value).toBe(true)
        name = "Bea"
        reset()
        expect(form.value.name).toBe("Bea")
        expect(dirty.value).toBe(false)
    })
})

describe("useUnsavedChanges", () => {
    test("prompts on dirty forms and supports cancel, save, failed save, and discard", async () => {
        const scope = effectScope()
        let allowSave = true
        let saveCalls = 0
        const {form, dirty, saved, reset} = scope.run(() => {
            const sync = useFormSync(() => ({name: "Ada"}))
            registerUnsavedForm(
                sync.dirty,
                async () => {
                    saveCalls++
                    if (!allowSave) {
                        return false
                    }
                    sync.saved({...sync.form.value})
                    return true
                },
                sync.reset
            )
            return sync
        })!

        const {pending, confirmLeave, decide} = useUnsavedChanges()
        expect(hasUnsavedChanges()).toBe(false)
        expect(await confirmLeave()).toBe(true)

        // Cancel stays on the page and keeps the edits dirty.
        form.value.name = "Changed"
        expect(hasUnsavedChanges()).toBe(true)
        const cancelPromise = confirmLeave()
        expect(pending.value).not.toBeNull()
        await decide("cancel")
        expect(await cancelPromise).toBe(false)
        expect(dirty.value).toBe(true)

        // Failed save keeps the user on the page.
        allowSave = false
        const failedSavePromise = confirmLeave()
        await decide("save")
        expect(await failedSavePromise).toBe(false)
        expect(saveCalls).toBe(1)
        expect(dirty.value).toBe(true)

        // Successful save marks clean and allows leaving.
        allowSave = true
        const savePromise = confirmLeave()
        await decide("save")
        expect(await savePromise).toBe(true)
        expect(saveCalls).toBe(2)
        expect(dirty.value).toBe(false)

        // Discard resets the dirty form immediately and allows leaving.
        form.value.name = "Discarded"
        expect(dirty.value).toBe(true)
        const discardPromise = confirmLeave()
        await decide("discard")
        expect(await discardPromise).toBe(true)
        expect(dirty.value).toBe(false)
        expect(form.value.name).toBe("Ada")

        // Scope disposal unregisters the form.
        form.value.name = "Leftover"
        expect(hasUnsavedChanges()).toBe(true)
        scope.stop()
        expect(hasUnsavedChanges()).toBe(false)
        // Silence unused helper check.
        saved({name: "Ada"})
        reset()
    })
})
