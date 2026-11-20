// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "alex-voice",
    platforms: [.macOS(.v15)],
    dependencies: [
        .package(url: "https://github.com/FluidInference/FluidAudio", exact: "0.18.3"),
    ],
    targets: [
        .executableTarget(
            name: "alex-voice",
            dependencies: [.product(name: "FluidAudio", package: "FluidAudio")],
            path: "Sources/AlexVoice"
        ),
    ]
)
