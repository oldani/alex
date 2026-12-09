import FluidAudio
import Foundation

actor Session {
    private struct Models {
        let vad: VadManager
        let asr: CoherePipeline.LoadedModels
        let tts: PocketTtsSmallManager
    }

    private static let asrModel = CohereAsrConfig.Model.transcribe2Nano

    private let directory: URL
    private let writer = Writer()
    private enum LoadStep {
        case vadDownload, vadCompile, asrDownload, asrCompile, ttsDownload, ttsCompile

        var event: Event {
            switch self {
            case .vadDownload, .asrDownload, .ttsDownload: return .downloading(nil)
            case .vadCompile, .asrCompile, .ttsCompile: return .compiling
            }
        }
    }
    private enum ModelState {
        case cold
        case loading(LoadStep, Event)
        case ready(Models)
    }
    private var models = ModelState.cold
    private var active: UInt32?
    private let clock = ContinuousClock()
    private var lastDownloadUpdate: ContinuousClock.Instant?
    private var speaking: Task<Void, Never>?
    private var transcriptionID = 0
    private var transcribing: [Int: Task<Void, Never>] = [:]
    /// Live captions: the utterance so far, recognized again after each further second of speech.
    private var partial: Task<Void, Never>?
    private var utterance = 0
    private var captioned = 0
    private var captionRun = 0
    private var lastCaption = ""
    private static let captionInterval = VadManager.sampleRate
    private let transcriber = CoherePipeline()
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

    func input(_ command: Command, tag: UInt32) async {
        if case .start = command {
            if active != tag { reset() }
            active = tag
            switch models {
            case .ready:
                await writer.send(.ready, session: tag)
            case .loading(_, let event):
                await writer.send(event, session: tag)
            case .cold:
                models = .loading(.vadDownload, .downloading(nil))
                Task { await load() }
            }
            return
        }

        guard active == tag else { return }
        switch command {
        case .start:
            break
        case .end:
            reset()
        case .playing(let on):
            playing = on
        case .silence:
            speaking?.cancel()
            speaking = nil
        case .speak(let id, let text):
            guard case .ready(let models) = models else { return }
            speaking?.cancel()
            speaking = Task {
                do {
                    try Task.checkCancellation()
                    for try await frame in try await models.tts.synthesizeStreaming(text: text) {
                        try Task.checkCancellation()
                        await writer.audio(frame.samples, id: id, session: tag)
                    }
                    try Task.checkCancellation()
                    await writer.send(.spoken(id), session: tag)
                } catch {
                    if !Task.isCancelled { await fail(error, tag: tag) }
                }
            }
        }
    }

    private func reset() {
        active = nil
        speaking?.cancel()
        speaking = nil
        for task in transcribing.values { task.cancel() }
        transcribing.removeAll()
        partial?.cancel()
        partial = nil
        playing = false
        vadState = .initial()
        samples = []
        preRoll = []
        detection = .waiting
    }

    private func load() async {
        do {
            let vadProgress = await begin(.vadDownload)
            let vad = try await VadManager(
                config: config, modelDirectory: directory.appendingPathComponent("vad"),
                progressHandler: vadProgress)

            let asrProgress = await begin(.asrDownload)
            let repo = Self.asrModel.repo
            let asrRoot = directory.appendingPathComponent("asr")
            let asrDirectory = asrRoot.appendingPathComponent(repo.folderName)
            // Checks the cache offline, downloads what is missing, and re-downloads once if loading fails.
            let asr = try await ModelHub.loadWithRecovery(
                repo, directory: asrRoot,
                requiredFiles: ModelNames.CohereTranscribe.requiredModelsWithWordTimestamps,
                progressHandler: asrProgress
            ) {
                await self.prepare(.asrCompile, .compiling)
                return try await CoherePipeline.loadModels(
                    encoderDir: asrDirectory, decoderDir: asrDirectory, vocabDir: asrDirectory,
                    model: Self.asrModel, wordTimestamps: false)
            }

            let ttsProgress = await begin(.ttsDownload)
            // These are the two steps PocketTtsSmallManager.initialize performs.
            let pack = try await PocketTtsSmallDownloader.ensurePack(
                .english18m, directory: directory.appendingPathComponent("tts"),
                progressHandler: ttsProgress)
            await prepare(.ttsCompile, .compiling)
            let tts = PocketTtsSmallManager(model: .english18m)
            try await tts.load(from: pack)

            models = .ready(Models(vad: vad, asr: asr, tts: tts))
            if let active { await writer.send(.ready, session: active) }
        } catch {
            models = .cold
            if let active { await fail(error, tag: active) }
        }
    }

    private func begin(_ step: LoadStep) async -> ProgressHandler {
        await prepare(step, step.event)
        return { progress in Task { await self.report(progress, during: step) } }
    }

    private func prepare(_ step: LoadStep, _ event: Event) async {
        models = .loading(step, event)
        if let active { await writer.send(event, session: active) }
    }

    private func report(_ progress: DownloadProgress, during step: LoadStep) async {
        guard case .loading(let current, _) = models, current == step else { return }
        switch progress.phase {
        case .compiling:
            // VAD performs its own load. ASR and TTS change stages explicitly below their downloads.
            if step == .vadDownload { await prepare(.vadCompile, .compiling) }
        case .listing, .downloading:
            let now = clock.now
            if let lastDownloadUpdate, now - lastDownloadUpdate < .milliseconds(250) { return }
            lastDownloadUpdate = now
            await prepare(step, .downloading(progress.fractionCompleted))
        }
    }

    private func fail(_ error: Error, tag: UInt32) async {
        let reason: Event.Failure
        switch error {
        case is DownloadError, is URLError: reason = .download
        default: reason = .helper
        }
        await writer.send(.failed(reason, error.localizedDescription), session: tag)
    }

    func audio(_ data: Data, tag: UInt32) async throws {
        guard active == tag, case .ready(let models) = models else { return }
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
                try await detect(hop, models: models, tag: tag)
            } catch {
                await fail(error, tag: tag)
                break
            }
        }
        samples.removeFirst(end)
    }

    private func detect(_ hop: [Float], models: Models, tag: UInt32) async throws {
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
                    begin(segment)
                    await writer.send(.speechStart, session: tag)
                }
            }
        case .candidate(let segment):
            if result.probability >= config.defaultThreshold {
                begin(segment + hop)
                await writer.send(.speechStart, session: tag)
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
                await writer.send(.speechEnd, session: tag)
                transcribe(Array(segment.prefix(limit)), models: models.asr, tag: tag)
            } else {
                detection = .speaking(segment)
                caption(segment, models: models.asr, tag: tag)
            }
        }
    }

    private func begin(_ segment: [Float]) {
        detection = .speaking(segment)
        utterance += 1
        captioned = 0
        lastCaption = ""
    }

    /// Recognizes the utterance so far when a second more of it has arrived and recognition is idle.
    private func caption(_ segment: [Float], models: CoherePipeline.LoadedModels, tag: UInt32) {
        guard partial == nil, transcribing.isEmpty, segment.count - captioned >= Self.captionInterval else { return }
        captioned = segment.count
        let id = utterance
        captionRun += 1
        let run = captionRun
        partial = Task {
            defer { if captionRun == run { partial = nil } }
            do {
                let result = try await transcriber.transcribe(
                    audio: segment, models: models, language: .english)
                let text = result.text.trimmingCharacters(in: .whitespacesAndNewlines)
                // Drop captions of an utterance that has ended: its transcript replaces them.
                guard !Task.isCancelled, !text.isEmpty, text != lastCaption, id == utterance,
                    case .speaking = detection
                else { return }
                lastCaption = text
                await writer.send(.partial(text), session: tag)
            } catch {
                if !Task.isCancelled { await fail(error, tag: tag) }
            }
        }
    }

    private func transcribe(_ segment: [Float], models: CoherePipeline.LoadedModels, tag: UInt32) {
        // Recognize in utterance order, independently of VAD.
        let previous = transcribing[transcriptionID]
        // A caption of this utterance is outdated now; recognition runs one call at a time.
        let caption = partial
        caption?.cancel()
        partial = nil
        transcriptionID += 1
        let id = transcriptionID
        transcribing[id] = Task {
            defer { transcribing.removeValue(forKey: id) }
            await caption?.value
            await previous?.value
            do {
                try Task.checkCancellation()
                // Segments stop at 30 s, inside Cohere's 35 s window.
                let result = try await transcriber.transcribe(
                    audio: segment, models: models, language: .english)
                try Task.checkCancellation()
                let text = result.text.trimmingCharacters(in: .whitespacesAndNewlines)
                if !text.isEmpty { await writer.send(.transcript(text), session: tag) }
            } catch {
                if !Task.isCancelled { await fail(error, tag: tag) }
            }
        }
    }
}
