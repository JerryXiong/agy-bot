// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "AgyBotApple",
    platforms: [
        .macOS(.v14),
        .iOS(.v17),
    ],
    products: [
        .library(
            name: "AgyBotCore",
            targets: ["AgyBotCore"]
        ),
        .executable(
            name: "AgyBotMac",
            targets: ["AgyBotMac"]
        ),
    ],
    dependencies: [
        .package(url: "https://github.com/swiftlang/swift-markdown.git", from: "0.9.0"),
        .package(url: "https://github.com/groue/GRDB.swift.git", from: "7.9.0"),
    ],
    targets: [
        .target(
            name: "AgyBotCore",
            dependencies: [
                .product(name: "Markdown", package: "swift-markdown"),
                .product(name: "GRDB", package: "GRDB.swift"),
            ],
            path: "Sources/AgyBotCore"
        ),
        .executableTarget(
            name: "AgyBotMac",
            dependencies: [
                "AgyBotCore",
            ],
            path: "Sources/AgyBotMac"
        ),
        .testTarget(
            name: "AgyBotCoreTests",
            dependencies: [
                "AgyBotCore",
            ],
            path: "Tests/AgyBotCoreTests"
        ),
    ]
)
