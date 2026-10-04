import Foundation

/// A JSON file in the shared container accessed atomically and across processes. Every read and every
/// read-modify-write runs inside an `NSFileCoordinator` coordination, so the app and the extensions serialize
/// their access and cannot clobber each other's values; writes use a temporary file plus rename (`.atomic`)
/// so a crash can never leave half written JSON behind.
public struct CoordinatedFile<Value: Codable> {
    public let url: URL

    // MARK: - Init

    public init(url: URL) {
        self.url = url
    }

    // MARK: - Access

    /// Reads the current value, nil when the file does not exist or cannot be parsed.
    public func read() -> Value? {
        return access(writing: false) {
            guard let data = try? Data(contentsOf: url) else { return nil }
            return try? JSONCoding.decoder.decode(Value.self, from: data)
        }
    }

    /// Replaces the value (nil removes the file).
    public func write(_ value: Value?) {
        access(writing: true) { store(value) }
    }

    /// Atomically reads, transforms and writes the value inside a single write coordination. This is the only
    /// safe way to append to a queue both the app and the extensions write to.
    @discardableResult
    public func mutate<R>(_ body: (inout Value?) -> R) -> R {
        return access(writing: true) {
            var value: Value? = (try? Data(contentsOf: url)).flatMap { try? JSONCoding.decoder.decode(Value.self, from: $0) }
            let result = body(&value)
            store(value)
            return result
        }
    }

    // MARK: - Helpers

    /// Encodes and atomically writes a value (nil removes the file).
    private func store(_ value: Value?) {
        guard let value = value, let data = try? JSONCoding.encoder.encode(value) else {
            try? FileManager.default.removeItem(at: url)
            return
        }
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: url, options: .atomic)
    }

    /// Runs `body` inside a file coordination (cross process mutual exclusion), falling back to a direct run
    /// when coordination itself fails so an update is never lost.
    private func access<R>(writing: Bool, _ body: () -> R) -> R {
        let coordinator = NSFileCoordinator(filePresenter: nil)
        var result: R?
        var coordinationError: NSError?
        let accessor: (URL) -> Void = { _ in result = body() }
        if writing {
            coordinator.coordinate(writingItemAt: url, options: [], error: &coordinationError, byAccessor: accessor)
        } else {
            coordinator.coordinate(readingItemAt: url, options: [], error: &coordinationError, byAccessor: accessor)
        }
        return result ?? body()
    }
}
