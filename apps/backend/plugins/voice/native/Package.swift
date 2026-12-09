// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "alex-voice",
    platforms: [.macOS(.v15)],
    dependencies: [
        // Past 0.18.6: #1243 loads the Cohere Transcribe 2.0 exports that decode correctly on every Neural Engine.
        .package(
            url: "https://github.com/FluidInference/FluidAudio",
            revision: "4f2da071b5c4d2fd948676163fb55a4a78e5de3c"),
    ],
    targets: [
        .executableTarget(
            name: "alex-voice",
            dependencies: [.product(name: "FluidAudio", package: "FluidAudio")],
            path: "Sources/AlexVoice"
        ),
    ]
)
