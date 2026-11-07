// swift-tools-version:5.9
import PackageDescription

// SaidatelaCore: platform independent code shared by the iOS app and its extensions
// (API client, models, policy engine, time math, storage and guardian code verification).
// The package must stay free of iOS-only frameworks so it can be built and tested on a macOS host.
let package = Package(
    name: "SaidatelaCore",
    defaultLocalization: "en",
    platforms: [
        .iOS(.v16),
        .macOS(.v13)
    ],
    products: [
        .library(name: "SaidatelaCore", targets: ["SaidatelaCore"])
    ],
    targets: [
        .target(
            name: "SaidatelaCore",
            path: "Sources/SaidatelaCore",
            resources: [.process("Resources")]
        ),
        .testTarget(
            name: "SaidatelaCoreTests",
            dependencies: ["SaidatelaCore"],
            path: "Tests/SaidatelaCoreTests"
        )
    ]
)
