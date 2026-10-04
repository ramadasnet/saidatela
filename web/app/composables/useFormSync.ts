// Keep an editable copy of remote data that only follows the source while it is untouched,
// so background refreshes (60s polls, server-side bumps like holiday auto-disable) never
// discard edits the user is still typing.
import {computed, ref, watch, type Ref} from "vue"

export function useFormSync<T>(source: () => T) {
    // Plain JSON snapshots: every form here holds serialisable values only.
    const serialize = (value: T) => JSON.stringify(value ?? null)
    const form = ref(JSON.parse(serialize(source()))) as Ref<T>
    const baseline = ref(serialize(form.value))
    const dirty = computed(() => serialize(form.value) !== baseline.value)

    // Adopt fresh remote values only when the relevant data actually changed and no edits are pending.
    watch(
        () => serialize(source()),
        (serialized) => {
            if (dirty.value || serialized === baseline.value) {
                return
            }
            form.value = JSON.parse(serialized)
            baseline.value = serialized
        }
    )

    // Mark a successful save. The baseline is the submitted snapshot, not the current form: edits typed
    // while the save was in flight were never sent, so they stay dirty instead of being marked saved.
    function saved(sent: T = form.value) {
        baseline.value = serialize(sent)
    }

    // Drop local edits and show whatever `source` returns now. Used when the edited entity changes
    // (another child) so a dirty form cannot be saved onto the new one.
    function reset() {
        const serialized = serialize(source())
        form.value = JSON.parse(serialized) as T
        baseline.value = serialized
    }

    return {form, dirty, saved, reset}
}
