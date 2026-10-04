// Keep an editable copy of remote data that only follows the source while it is untouched,
// so background refreshes (60s polls, server-side bumps like holiday auto-disable) never
// discard edits the user is still typing.
import type {Ref} from "vue"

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

    // Mark the current local values as the new baseline after a successful save.
    function saved() {
        baseline.value = serialize(form.value)
    }

    return {form, dirty, saved}
}
