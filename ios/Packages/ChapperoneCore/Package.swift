// swift-tools-version:5.9
import PackageDescription

// ChapperoneCore: platform independent code shared by the iOS app and its extensions
// (API client, models, policy engine, time math, storage and PIN hashing).
// The package must stay free of iOS-only frameworks so it can be built and tested on a macOS host.
let package = Package(
    name: "ChapperoneCore",
    platforms: [
        .iOS(.v16),
        .macOS(.v13)
    ],
    products: [
        .library(name: "ChapperoneCore", targets: ["ChapperoneCore"])
    ],
    targets: [
        .target(
            name: "ChapperoneCore",
            path: "Sources/ChapperoneCore"
        ),
        .testTarget(
            name: "ChapperoneCoreTests",
            dependencies: ["ChapperoneCore"],
            path: "Tests/ChapperoneCoreTests"
        )
    ]
)
