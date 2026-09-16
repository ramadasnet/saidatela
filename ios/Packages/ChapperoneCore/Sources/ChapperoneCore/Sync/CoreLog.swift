import Foundation
#if canImport(os)
import os
#endif

/// Minimal logging facade so every target logs under the same subsystem.
public struct CoreLog: Sendable {
    public static let subsystem = "net.ramadasnet.chapperone"
    private let category: String
    #if canImport(os)
    private let logger: Logger
    #endif

    public init(category: String) {
        self.category = category
        #if canImport(os)
        self.logger = Logger(subsystem: CoreLog.subsystem, category: category)
        #endif
    }

    public func info(_ message: String) {
        #if canImport(os)
        logger.info("\(message, privacy: .public)")
        #else
        print("[\(category)] \(message)")
        #endif
    }

    public func warning(_ message: String) {
        #if canImport(os)
        logger.warning("\(message, privacy: .public)")
        #else
        print("[\(category)] WARNING \(message)")
        #endif
    }

    public func error(_ message: String) {
        #if canImport(os)
        logger.error("\(message, privacy: .public)")
        #else
        print("[\(category)] ERROR \(message)")
        #endif
    }
}
