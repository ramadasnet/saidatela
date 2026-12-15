// Switching the edited record must discard a dirty form instead of saving it onto the new record.
import {describe, expect, test} from "bun:test"
import {effectScope, ref} from "vue"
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

    test("save and leave runs the form's native validation before saving", async () => {
        const scope = effectScope()
        let valid = false
        let reported = 0
        let saveCalls = 0
        const element = ref({checkValidity: () => valid, reportValidity: () => (reported++, valid)})
        const {form} = scope.run(() => {
            const sync = useFormSync(() => ({name: "Ada"}))
            registerUnsavedForm(
                sync.dirty,
                () => {
                    saveCalls++
                    sync.saved({...sync.form.value})
                    return true
                },
                sync.reset,
                element
            )
            return sync
        })!
        const {confirmLeave, decide} = useUnsavedChanges()

        // An invalid form (for example a cleared required field) is not saved and keeps the user on the page.
        form.value.name = ""
        const blocked = confirmLeave()
        await decide("save")
        expect(await blocked).toBe(false)
        expect(saveCalls).toBe(0)
        expect(reported).toBe(1)

        valid = true
        form.value.name = "Bea"
        const allowed = confirmLeave()
        await decide("save")
        expect(await allowed).toBe(true)
        expect(saveCalls).toBe(1)
        scope.stop()
    })

    test("save and leave waits for the save already started by the bar", async () => {
        const scope = effectScope()
        let finishSave!: () => void
        let saveCalls = 0
        const savePending = new Promise<void>((resolve) => (finishSave = resolve))
        const sync = scope.run(() => {
            const form = useFormSync(() => ({name: "Ada"}))
            registerUnsavedForm(
                form.dirty,
                async () => {
                    saveCalls++
                    await savePending
                    form.saved({...form.form.value})
                    return true
                },
                form.reset
            )
            return form
        })!
        sync.form.value.name = "Bea"

        const bar = useUnsavedChanges()
        const navigation = useUnsavedChanges()
        const barSave = bar.saveAll()
        await Promise.resolve()
        const leave = navigation.confirmLeave()
        const decision = navigation.decide("save")
        finishSave()

        await decision
        expect(await leave).toBe(true)
        expect(await barSave).toMatchObject({ok: true, canLeave: true})
        expect(saveCalls).toBe(1)
        scope.stop()
    })

    test("discard waits for an active save and skips queued forms", async () => {
        const scope = effectScope()
        const childId = ref("child-a")
        let finishFirst!: () => void
        let firstCalls = 0
        let queuedCalls = 0
        const firstPending = new Promise<void>((resolve) => (finishFirst = resolve))
        const forms = scope.run(() => {
            const first = useFormSync(() => ({name: "Ada"}))
            const queued = useFormSync(() => ({name: "Bea"}))
            registerUnsavedForm(
                first.dirty,
                async () => {
                    firstCalls++
                    await firstPending
                    first.saved({...first.form.value})
                    return true
                },
                first.reset,
                undefined,
                undefined,
                childId
            )
            registerUnsavedForm(
                queued.dirty,
                () => {
                    queuedCalls++
                    queued.saved({...queued.form.value})
                    return true
                },
                queued.reset,
                undefined,
                undefined,
                childId
            )
            return {first, queued}
        })!
        forms.first.form.value.name = "Changed Ada"
        forms.queued.form.value.name = "Changed Bea"

        const bar = useUnsavedChanges()
        const navigation = useUnsavedChanges()
        const barSave = bar.saveAll()
        await Promise.resolve()
        const leave = navigation.confirmLeave()
        const decision = navigation.decide("discard")
        finishFirst()

        await decision
        expect(await leave).toBe(true)
        expect(await barSave).toMatchObject({ok: true, canLeave: false})
        expect(firstCalls).toBe(1)
        expect(queuedCalls).toBe(0)
        expect(forms.first.dirty.value).toBe(false)
        expect(forms.queued.dirty.value).toBe(false)
        scope.stop()
    })

    test("reports a successful save separately from edits made while it was pending", async () => {
        const scope = effectScope()
        let finishSave!: () => void
        const savePending = new Promise<void>((resolve) => (finishSave = resolve))
        const form = scope.run(() => {
            const sync = useFormSync(() => ({name: "Ada"}))
            registerUnsavedForm(
                sync.dirty,
                async () => {
                    const sent = {...sync.form.value}
                    await savePending
                    sync.saved(sent)
                    return true
                },
                sync.reset
            )
            return sync
        })!
        form.form.value.name = "Bea"

        const save = useUnsavedChanges().saveAll()
        await Promise.resolve()
        form.form.value.name = "Cleo"
        finishSave()

        expect(await save).toMatchObject({ok: true, canLeave: false})
        expect(form.dirty.value).toBe(true)
        scope.stop()
    })
})
