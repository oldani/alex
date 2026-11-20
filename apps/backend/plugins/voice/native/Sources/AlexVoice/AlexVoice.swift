import Foundation

@main struct AlexVoice {
    static func main() async {
        let args = CommandLine.arguments
        guard args.count == 3, args[1] == "--models", !args[2].isEmpty else {
            log("Usage: alex-voice --models <directory>")
            exit(2)
        }
        let session = Session(directory: URL(fileURLWithPath: args[2], isDirectory: true))
        do {
            let decoder = JSONDecoder()
            while let frame = try await Frame.read() {
                if frame.kind == 0 {
                    try await session.input(decoder.decode(Command.self, from: frame.payload), tag: frame.session)
                } else {
                    try await session.audio(frame.payload, tag: frame.session)
                }
            }
        } catch {
            log("Voice helper: \(error.localizedDescription)")
            exit(1)
        }
        exit(0)
    }
}

func log(_ text: String) {
    try? FileHandle.standardError.write(contentsOf: Data((text + "\n").utf8))
}
