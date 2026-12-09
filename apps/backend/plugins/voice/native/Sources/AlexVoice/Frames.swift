import Foundation

enum FrameError: Error {
    case invalidHeader, truncated, invalidAudio
}

struct Frame: Sendable {
    let session: UInt32
    let kind: UInt8
    let payload: Data
    static let limit = 1_048_576

    // Pipe reads block a dedicated queue, not the Swift executors loading models or writing replies.
    private static let reader = DispatchQueue(label: "alex.voice.stdin")

    static func read() async throws -> Frame? {
        try await withCheckedThrowingContinuation { continuation in
            reader.async {
                continuation.resume(with: Result { try readFrame() })
            }
        }
    }

    private static func readFrame() throws -> Frame? {
        guard let header = try readBlock(9) else { return nil }
        let (session, length) = header.withUnsafeBytes { bytes in
            (UInt32(bigEndian: bytes.loadUnaligned(fromByteOffset: 1, as: UInt32.self)),
             Int(UInt32(bigEndian: bytes.loadUnaligned(fromByteOffset: 5, as: UInt32.self))))
        }
        let kind = header[0]
        guard session != 0, kind <= 1, length <= limit else { throw FrameError.invalidHeader }
        guard let payload = try readBlock(length) else { throw FrameError.truncated }
        return Frame(session: session, kind: kind, payload: payload)
    }

    private static func readBlock(_ length: Int) throws -> Data? {
        var data = Data()
        while data.count < length {
            guard let chunk = try FileHandle.standardInput.read(upToCount: length - data.count), !chunk.isEmpty else {
                if data.isEmpty { return nil }
                throw FrameError.truncated
            }
            data.append(chunk)
        }
        return data
    }
}

enum Command: Decodable {
    case start, end, speak(id: String, text: String), silence, playing(Bool)

    private enum Key: String, CodingKey { case type, id, text, on }
    private enum Kind: String, Decodable { case start, end, speak, silence, playing }

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: Key.self)
        switch try fields.decode(Kind.self, forKey: .type) {
        case .start: self = .start
        case .end: self = .end
        case .speak:
            self = .speak(id: try fields.decode(String.self, forKey: .id),
                          text: try fields.decode(String.self, forKey: .text))
        case .silence: self = .silence
        case .playing: self = .playing(try fields.decode(Bool.self, forKey: .on))
        }
    }
}

enum Event: Encodable {
    enum Failure: String, Encodable { case download, helper }
    case downloading(Double?), compiling, ready, speechStart, speechEnd
    case partial(String), transcript(String), spoken(String), failed(Failure, String)

    private enum Key: String, CodingKey { case type, stage, progress, reason, message, text, id }

    func encode(to encoder: Encoder) throws {
        var fields = encoder.container(keyedBy: Key.self)
        switch self {
        case .downloading(let progress):
            try fields.encode("preparing", forKey: .type)
            try fields.encode("download", forKey: .stage)
            try fields.encodeIfPresent(progress, forKey: .progress)
        case .compiling:
            try fields.encode("preparing", forKey: .type)
            try fields.encode("compile", forKey: .stage)
        case .ready: try fields.encode("ready", forKey: .type)
        case .speechStart: try fields.encode("speech_start", forKey: .type)
        case .speechEnd: try fields.encode("speech_end", forKey: .type)
        case .partial(let text):
            try fields.encode("partial", forKey: .type)
            try fields.encode(text, forKey: .text)
        case .transcript(let text):
            try fields.encode("transcript", forKey: .type)
            try fields.encode(text, forKey: .text)
        case .spoken(let id):
            try fields.encode("spoken", forKey: .type)
            try fields.encode(id, forKey: .id)
        case .failed(let reason, let message):
            try fields.encode("failed", forKey: .type)
            try fields.encode(reason, forKey: .reason)
            try fields.encode(message, forKey: .message)
        }
    }
}

actor Writer {
    func send(_ event: Event, session: UInt32) {
        do {
            try write(kind: 0, session: session, payload: JSONEncoder().encode(event))
        } catch {
            log("Voice output: \(error.localizedDescription)")
            exit(1)
        }
    }

    func audio(_ samples: [Float], id: String, session: UInt32) {
        guard !samples.isEmpty else { return }
        let pcm = samples.map { sample in
            Int16((sample.isFinite ? min(1, max(-1, sample)) : 0) * 32767).littleEndian
        }
        let bytes = Data(id.utf8)
        var length = UInt16(bytes.count).bigEndian
        var payload = withUnsafeBytes(of: &length) { Data($0) }
        payload.append(bytes)
        pcm.withUnsafeBytes { payload.append(contentsOf: $0) }
        do {
            try write(kind: 1, session: session, payload: payload)
        } catch {
            log("Voice output: \(error.localizedDescription)")
            exit(1)
        }
    }

    private func write(kind: UInt8, session: UInt32, payload: Data) throws {
        guard payload.count <= Frame.limit else { throw FrameError.invalidHeader }
        var frame = Data([kind])
        var tag = session.bigEndian
        var length = UInt32(payload.count).bigEndian
        withUnsafeBytes(of: &tag) { frame.append(contentsOf: $0) }
        withUnsafeBytes(of: &length) { frame.append(contentsOf: $0) }
        frame.append(payload)
        try FileHandle.standardOutput.write(contentsOf: frame)
    }
}
