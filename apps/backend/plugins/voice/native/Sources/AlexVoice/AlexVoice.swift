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
            var bytes = FileHandle.standardInput.bytes.makeAsyncIterator()
            while let frame = try await Frame.read(from: &bytes) {
                switch frame {
                case .text(let data):
                    try await session.input(JSONDecoder().decode(Command.self, from: data))
                case .audio(let data):
                    try await session.audio(data)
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
