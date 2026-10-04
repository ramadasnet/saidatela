// Per-key async lock. Device event batches are filtered against `lastSsid` and then persisted;
// two overlapping posts for the same device must not both observe the same snapshot.
const tails = new Map<string, Promise<unknown>>()

// Run `task` after every earlier task for `key` has finished. A failing earlier task does not
// block the next one. The lock is in-process, matching the single-instance deployments this app targets.
export function serializeByKey<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = tails.get(key) ?? Promise.resolve()
    const run = previous.then(task, task)
    tails.set(key, run)
    const release = () => {
        if (tails.get(key) === run) {
            tails.delete(key)
        }
    }
    run.then(release, release)
    return run
}
