import Foundation

/// Failures while reading or writing a shared queue. Callers must not treat these as an empty queue:
/// doing so would replace the file and drop everything that was already queued.
public enum CoordinatedFileError: Error {
    /// The file exists but could not be read or decoded.
    case unreadable
    /// The replacement could not be written.
    case persistenceFailed(String)
    /// Cross-process coordination did not run. The update is not applied unsynchronized.
    case coordinationFailed(String)
}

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

    /// Reads the current value, nil when the file does not exist. A file that exists but cannot be parsed
    /// throws instead of looking empty.
    public func read() throws -> Value? {
        return try access(writing: false) {
            guard FileManager.default.fileExists(atPath: url.path) else { return nil }
            return try decode()
        }
    }

    /// Replaces the value (nil removes the file).
    public func write(_ value: Value?) throws {
        try access(writing: true) { try store(value) }
    }

    /// Atomically reads, transforms and writes the value inside a single write coordination. This is the only
    /// safe way to append to a queue both the app and the extensions write to. A file that cannot be read is
    /// left untouched.
    @discardableResult
    public func mutate<R>(_ body: (inout Value?) throws -> R) throws -> R {
        return try access(writing: true) {
            var value: Value?
            if FileManager.default.fileExists(atPath: url.path) {
                value = try decode()
            }
            let result = try body(&value)
            try store(value)
            return result
        }
    }

    // MARK: - Helpers

    /// Decodes the file, or throws when the bytes are not the expected JSON.
    private func decode() throws -> Value {
        do {
            let data = try Data(contentsOf: url)
            return try JSONCoding.decoder.decode(Value.self, from: data)
        } catch {
            throw CoordinatedFileError.unreadable
        }
    }

    /// Encodes and atomically writes a value (nil removes the file).
    private func store(_ value: Value?) throws {
        guard let value = value else {
            if FileManager.default.fileExists(atPath: url.path) {
                do {
                    try FileManager.default.removeItem(at: url)
                } catch {
                    throw CoordinatedFileError.persistenceFailed(error.localizedDescription)
                }
            }
            return
        }
        let data: Data
        do {
            data = try JSONCoding.encoder.encode(value)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: url, options: .atomic)
        } catch let error as CoordinatedFileError {
            throw error
        } catch {
            throw CoordinatedFileError.persistenceFailed(error.localizedDescription)
        }
    }

    /// Runs `body` inside a file coordination (cross process mutual exclusion). A coordination failure is
    /// thrown: falling back to an uncoordinated read-modify-write would let the app and an extension overwrite
    /// each other.
    private func access<R>(writing: Bool, _ body: () throws -> R) throws -> R {
        let coordinator = NSFileCoordinator(filePresenter: nil)
        var result: Result<R, Error>?
        var coordinationError: NSError?
        let accessor: (URL) -> Void = { _ in
            result = Result { try body() }
        }
        if writing {
            coordinator.coordinate(writingItemAt: url, options: [], error: &coordinationError, byAccessor: accessor)
        } else {
            coordinator.coordinate(readingItemAt: url, options: [], error: &coordinationError, byAccessor: accessor)
        }
        if let coordinationError = coordinationError {
            throw CoordinatedFileError.coordinationFailed(coordinationError.localizedDescription)
        }
        guard let result = result else {
            throw CoordinatedFileError.coordinationFailed("coordination did not run")
        }
        return try result.get()
    }
}
