import Foundation
import FamilyControls
import ManagedSettings
import ChapperoneCore

/// Persists the `FamilyActivitySelection`s picked by the parent on the device, keyed by `SelectionKey`,
/// in the App Group so the extensions can resolve the opaque tokens when applying shields.
final class SelectionStore {
    private let store: SharedStore
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()
    private let log = CoreLog(category: "Selections")

    // MARK: - Init

    init(store: SharedStore) {
        self.store = store
    }

    // MARK: - Read / write

    /// Selection for a key, empty when nothing was picked yet.
    func selection(for key: SelectionKey) -> FamilyActivitySelection {
        guard let data = store.selectionData(for: key) else { return FamilyActivitySelection() }
        do {
            return try decoder.decode(FamilyActivitySelection.self, from: data)
        } catch {
            log.warning("Could not decode selection \(key): \(error.localizedDescription)")
            return FamilyActivitySelection()
        }
    }

    /// Stores a selection (removes the key when the selection is empty).
    func save(_ selection: FamilyActivitySelection, for key: SelectionKey) {
        if selection.applicationTokens.isEmpty && selection.categoryTokens.isEmpty && selection.webDomainTokens.isEmpty {
            store.setSelectionData(nil, for: key)
            return
        }
        do {
            store.setSelectionData(try encoder.encode(selection), for: key)
        } catch {
            log.error("Could not encode selection \(key): \(error.localizedDescription)")
        }
    }

    /// True when the selection contains at least one token.
    func hasSelection(for key: SelectionKey) -> Bool {
        let selection = self.selection(for: key)
        return !(selection.applicationTokens.isEmpty && selection.categoryTokens.isEmpty && selection.webDomainTokens.isEmpty)
    }

    /// Number of picked items (apps + categories + web domains) for the UI.
    func count(for key: SelectionKey) -> Int {
        let selection = self.selection(for: key)
        return selection.applicationTokens.count + selection.categoryTokens.count + selection.webDomainTokens.count
    }

    // MARK: - Token unions

    /// Application tokens of all the given selections.
    func applicationTokens(for keys: [SelectionKey]) -> Set<ApplicationToken> {
        return keys.reduce(into: Set<ApplicationToken>()) { $0.formUnion(selection(for: $1).applicationTokens) }
    }

    /// Category tokens of all the given selections.
    func categoryTokens(for keys: [SelectionKey]) -> Set<ActivityCategoryToken> {
        return keys.reduce(into: Set<ActivityCategoryToken>()) { $0.formUnion(selection(for: $1).categoryTokens) }
    }

    /// Web domain tokens of all the given selections.
    func webDomainTokens(for keys: [SelectionKey]) -> Set<WebDomainToken> {
        return keys.reduce(into: Set<WebDomainToken>()) { $0.formUnion(selection(for: $1).webDomainTokens) }
    }

    // MARK: - Maintenance

    /// Drops schedule selections whose id no longer exists in the state.
    func pruneSchedules(keeping ids: [String]) {
        let prefix = SharedStoreKey.selectionPrefix.rawValue + "selection.schedule."
        for key in store.defaults.dictionaryRepresentation().keys where key.hasPrefix(prefix) {
            let id = String(key.dropFirst(prefix.count))
            if !ids.contains(id) {
                store.setSelectionData(nil, for: .schedule(id: id))
            }
        }
    }

    /// Removes every selection (unlink).
    func clearAll() {
        let prefix = SharedStoreKey.selectionPrefix.rawValue
        for key in store.defaults.dictionaryRepresentation().keys where key.hasPrefix(prefix) {
            store.defaults.removeObject(forKey: key)
        }
    }
}
