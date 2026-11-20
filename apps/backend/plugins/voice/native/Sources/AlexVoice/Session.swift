import FluidAudio
import Foundation

actor Session {
    private struct Models {
        let vad: VadManager
        let asr: AsrManager
        let tts: PocketTtsSmallManager
    }

    private let directory: URL
    private let writer = Writer()
    private var models: Models?
    private var loading = false
    private var active = false
    private var preparation: Event?
    private var modelLoad = 0
    private let clock = ContinuousClock()
    private var lastDownloadUpdate: ContinuousClock.Instant?
    private var speaking: Task<Void, Never>?
    private var transcriptionID = 0
    private var transcribing: [Int: Task<Void, Never>] = [:]
    private var playing = false
    private let config = VadConfig(computeUnits: .cpuOnly)
    private let segmentation = VadSegmentationConfig(minSpeechDuration: 0.25, minSilenceDuration: 0.8)
    private var vadState = VadStreamState.initial()
    private var samples: [Float] = []
    private var preRoll: [Float] = []
    private enum Detection {
        case waiting
        case candidate([Float])
        case speaking([Float])
    }
    private var detection: Detection = .waiting

    init(directory: URL) {
        self.directory = directory
    }

    func input(_ command: Command) async {
        switch command {
        case .start:
            active = true
            if models != nil {
                await writer.send(Event(type: "ready"))
            } else if loading {
                if let preparation { await writer.send(preparation) }
            } else {
                loading = true
                Task { await load() }
            }
        case .end:
            active = false
            speaking?.cancel()
            speaking = nil
            for task in transcribing.values { task.cancel() }
            transcribing.removeAll()
            playing = false
            vadState = .initial()
            samples = []
            preRoll = []
            detection = .waiting
        case .playing(let on):
            playing = on
        case .silence:
            speaking?.cancel()
            speaking = nil
        case .speak(let id, let text):
            guard active, let tts = models?.tts else { return }
            speaking?.cancel()
            speaking = Task {
                do {
                    try Task.checkCancellation()
                    for try await frame in try await tts.synthesizeStreaming(text: text) {
                        try Task.checkCancellation()
                        await writer.audio(frame.samples)
                    }
                    try Task.checkCancellation()
                    await writer.send(Event(type: "spoken", id: id))
                } catch {
                    if !Task.isCancelled { await fail(error) }
                }
            }
        }
    }

    private func load() async {
        do {
            let vadProgress = await prepareModel()
            let vad = try await VadManager(
                config: config, modelDirectory: directory.appendingPathComponent("vad"),
                progressHandler: vadProgress)

            let asrProgress = await prepareModel()
            // Split downloadAndLoad at its compile boundary to report the stage accurately.
            let asrDirectory = try await AsrModels.download(
                to: directory.appendingPathComponent("asr"), version: .ultra,
                progressHandler: asrProgress)
            await compiling()
            let asrModels = try await AsrModels.load(from: asrDirectory, version: .ultra)
            let asr = AsrManager(config: .default)
            try await asr.loadModels(asrModels)

            let ttsProgress = await prepareModel()
            // These are the two steps PocketTtsSmallManager.initialize performs.
            let pack = try await PocketTtsSmallDownloader.ensurePack(
                .english18m, directory: directory.appendingPathComponent("tts"),
                progressHandler: ttsProgress)
            await compiling()
            let tts = PocketTtsSmallManager(model: .english18m)
            try await tts.load(from: pack)

            models = Models(vad: vad, asr: asr, tts: tts)
            if active { await writer.send(Event(type: "ready")) }
        } catch {
            modelLoad += 1
            await fail(error)
        }
        preparation = nil
        loading = false
    }

    private func prepareModel() async -> ProgressHandler {
        await compiling()
        let token = modelLoad
        return { progress in Task { await self.report(progress, token: token) } }
    }

    private func compiling() async {
        modelLoad += 1
        await prepare(Event(type: "preparing", stage: "compile"))
    }

    private func prepare(_ event: Event) async {
        preparation = event
        if active { await writer.send(event) }
    }

    private func report(_ progress: DownloadProgress, token: Int) async {
        guard token == modelLoad else { return }
        switch progress.phase {
        case .compiling:
            if preparation?.stage != "compile" {
                await prepare(Event(type: "preparing", stage: "compile"))
            }
        case .listing, .downloading:
            let now = clock.now
            if let lastDownloadUpdate, now - lastDownloadUpdate < .milliseconds(250) { return }
            lastDownloadUpdate = now
            await prepare(Event(type: "preparing", stage: "download", progress: progress.fractionCompleted))
        }
    }

    private func fail(_ error: Error) async {
        guard active else { return }
        let reason: String
        switch error {
        case is DownloadError, is URLError, AsrModelsError.downloadFailed: reason = "download"
        default: reason = "helper"
        }
        await writer.send(Event(type: "failed", reason: reason, message: error.localizedDescription))
    }

    func audio(_ data: Data) async throws {
        guard active, let models else { return }
        guard data.count.isMultiple(of: 2) else { throw FrameError.invalidAudio }
        samples += data.withUnsafeBytes { bytes in
            stride(from: 0, to: bytes.count, by: 2).map { offset in
                let sample = bytes.loadUnaligned(fromByteOffset: offset, as: Int16.self)
                return Float(Int16(littleEndian: sample)) / 32768
            }
        }
        let hopSize = VadManager.chunkSize
        let end = samples.count / hopSize * hopSize
        for offset in stride(from: 0, to: end, by: hopSize) {
            let hop = Array(samples[offset..<(offset + hopSize)])
            do {
                try await detect(hop, models: models)
            } catch {
                await fail(error)
                break
            }
        }
        samples.removeFirst(end)
    }

    private func detect(_ hop: [Float], models: Models) async throws {
        let result = try await models.vad.processStreamingChunk(hop, state: vadState, config: segmentation)
        vadState = result.state
        defer { preRoll = hop }
        switch detection {
        case .waiting:
            if result.event?.isStart == true {
                let segment = preRoll + hop
                if playing {
                    detection = .candidate(segment)
                } else {
                    detection = .speaking(segment)
                    await writer.send(Event(type: "speech_start"))
                }
            }
        case .candidate(let segment):
            if result.probability >= config.defaultThreshold {
                detection = .speaking(segment + hop)
                await writer.send(Event(type: "speech_start"))
            } else {
                detection = .waiting
                vadState = .initial()
            }
        case .speaking(var segment):
            // Drop the stored copy before appending so the buffer can grow in place.
            detection = .waiting
            segment.append(contentsOf: hop)
            let limit = 30 * VadManager.sampleRate
            if result.event?.isEnd == true || segment.count >= limit {
                if segment.count >= limit { vadState = .initial() }
                await writer.send(Event(type: "speech_end"))
                transcribe(Array(segment.prefix(limit)), asr: models.asr)
            } else {
                detection = .speaking(segment)
            }
        }
    }

    private func transcribe(_ segment: [Float], asr: AsrManager) {
        // Recognize in utterance order, independently of VAD.
        let previous = transcribing[transcriptionID]
        transcriptionID += 1
        let id = transcriptionID
        transcribing[id] = Task {
            defer { transcribing.removeValue(forKey: id) }
            await previous?.value
            do {
                try Task.checkCancellation()
                var decoder = try TdtDecoderState()
                let result = try await asr.transcribe(segment, decoderState: &decoder)
                try Task.checkCancellation()
                let text = result.text.trimmingCharacters(in: .whitespacesAndNewlines)
                if !text.isEmpty { await writer.send(Event(type: "transcript", text: text)) }
            } catch {
                if !Task.isCancelled { await fail(error) }
            }
        }
    }
}
