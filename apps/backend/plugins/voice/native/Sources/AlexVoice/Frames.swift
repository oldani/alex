import Foundation

enum FrameError: Error {
    case invalidHeader, truncated, invalidAudio
}

enum Frame {
    case text(Data), audio(Data)

    static let limit = 1_048_576

    static func read<I: AsyncIteratorProtocol>(from bytes: inout I) async throws -> Frame?
    where I.Element == UInt8 {
        guard let kind = try await bytes.next() else { return nil }
        var length = 0
        for _ in 0..<4 {
            guard let byte = try await bytes.next() else { throw FrameError.truncated }
            length = (length << 8) | Int(byte)
        }
        guard kind <= 1, length <= limit else { throw FrameError.invalidHeader }
        var data = Data()
        data.reserveCapacity(length)
        for _ in 0..<length {
            guard let byte = try await bytes.next() else { throw FrameError.truncated }
            data.append(byte)
        }
        return kind == 0 ? .text(data) : .audio(data)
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

struct Event: Encodable {
    let type: String
    var stage: String? = nil
    var progress: Double? = nil
    var reason: String? = nil
    var message: String? = nil
    var text: String? = nil
    var id: String? = nil
}

actor Writer {
    func send(_ event: Event) {
        do {
            try write(kind: 0, payload: JSONEncoder().encode(event))
        } catch {
            log("Voice output: \(error.localizedDescription)")
            exit(1)
        }
    }

    func audio(_ samples: [Float]) {
        let pcm = samples.map { sample in
            Int16((sample.isFinite ? min(1, max(-1, sample)) : 0) * 32767).littleEndian
        }
        do {
            try write(kind: 1, payload: pcm.withUnsafeBytes { Data($0) })
        } catch {
            log("Voice output: \(error.localizedDescription)")
            exit(1)
        }
    }

    private func write(kind: UInt8, payload: Data) throws {
        guard payload.count <= Frame.limit else { throw FrameError.invalidHeader }
        var frame = Data([kind])
        var length = UInt32(payload.count).bigEndian
        withUnsafeBytes(of: &length) { frame.append(contentsOf: $0) }
        frame.append(payload)
        try FileHandle.standardOutput.write(contentsOf: frame)
    }
}
