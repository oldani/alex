# Plan: hands-free mode

Status: implemented. The physical iPhone check remains open.

## Goal

On a phone, the owner talks to the agent and listens to it. Speaking sends a
message; it isn't dictation into the composer. When the agent finishes a turn,
the phone reads its short final answer aloud. Everything runs on the owner's
Mac: the phone only records and plays audio.

## Decisions

Confirmed by the owner:

1. **The phone is in hand with the screen on.** No background or locked-screen
   use. Locking the phone or leaving the page ends hands-free mode.
2. **Local models only, no browser speech APIs.** The phone uses
   `getUserMedia` and Web Audio to record and play. Speech detection,
   recognition, and synthesis run on the Mac. Python is out.
3. **FluidAudio.** A small Swift helper built on
   [FluidAudio](https://github.com/FluidInference/FluidAudio), pinned to the
   tag `v0.18.3`, runs the models with Core ML, mostly on the Neural Engine.
4. **Only the current conversation.** The composer turns the mode on and off.
5. **The final answer is what's spoken.** While hands-free is on, the agent
   keeps its final answer short and written to be heard, and the phone reads
   that answer aloud. There's no special markup. Details stay on screen in the
   tool cards, and the owner can ask for more.
6. **The owner speaks English or Spanish, and listens in English.**
   Recognition detects the language by itself. The spoken answer is always
   in English, so one English voice is enough.
7. **Fixed voice and speed.** No settings in v1.
8. **A process, not a Node addon.** See
   [Why a process, not an addon](#why-a-process-not-an-addon).

Following from those:

9. **Models.**

   | Job              | FluidAudio API                                         | Runs on            |
   | ---------------- | ------------------------------------------------------ | ------------------ |
   | Speech detection | `VadManager` (Silero v6.2.1, 4,096-sample hops)        | CPU                |
   | Recognition      | `AsrModels.downloadAndLoad(version: .ultra)`           | Neural Engine      |
   | Speech           | `PocketTtsSmallManager(model: .english18m)`, its voice | Neural Engine, CPU |

   Parakeet `ultra` is the 0.6B TDT model post-trained from v3: 25 languages,
   FluidAudio's recommended default. Step 1 measures the helper's peak memory.
   If it goes over 1 GB, switch recognition to `.redux` (183 MB encoder,
   slightly less accurate) in the same commit, and say so in the commit
   message.

10. **One helper process, started on demand.** The `voice` server plugin
    starts the helper when a phone turns hands-free on, and stops it 5 minutes
    after the last session ends. Stopping the process is what returns the
    memory. The models never load into Alex's server or workers.
11. **The helper is built on the Mac, on first use.** The plugin runs
    `swift build -c release` the first time a session starts, and again when
    the helper's sources change. Machines that never use hands-free never
    build it. Only macOS 15 or later is supported. Elsewhere, the session
    fails with "Hands-free needs macOS 15 or later with the Xcode command line
    tools."
12. **Speaking sends, after a short pause.** When the helper hears the end of
    speech (0.8 s of silence), the phone shows the text with a 1.5 s
    countdown, **Sending… Cancel**. Talking again during the countdown stops
    it and appends the next part to the same message, so a pause mid-thought
    doesn't split the message. When the countdown ends, the page sends the
    message the way the composer does: while the agent runs, it steers, like
    **Enter**.
13. **Voice commands.** If one utterance (one transcript, not the appended
    message) is exactly one of these words, ignoring case, surrounding
    whitespace, and punctuation, it's a command rather than text:
    - "stop" stops the run, and drops any pending message,
    - "cancel" drops the pending message,
    - "repeat" plays the last spoken answer again.
14. **Interrupting.** When the owner starts talking while an answer plays,
    the playback stops at once. The phone asks for echo cancellation. While
    audio plays, the helper reports a speech start only after two hops in a
    row (512 ms) are speech, so the phone's own speaker is less likely to stop
    the playback.
15. **Tones.** The phone plays a short tone when a message is sent and when a
    run ends. The page generates them with an oscillator; there are no audio
    files.
16. **No stored data.** The mode lives in the page and isn't saved. The only
    new files in `ALEX_HOME` are the model cache and the helper build, and
    both can be deleted and rebuilt.

## How it fits together

```text
phone (page)                 server: voice plugin              helper (Swift)
mic ── PCM16 16 kHz ──▶ /voice socket ─── stdio frames ───▶ VAD ─▶ Parakeet
    ◀── events, text ───               ◀──────────────────
speaker ◀── PCM16 24 kHz ◀──────────── ◀── speak ─────────▶ Pocket TTS
page ── holds alex.voice ──▶ worker: hands_free prompt section while held
```

- **The page** records and plays. It holds the worker-served `alex.voice`
  remote while the mode is on, and talks to the `/voice` plugin socket on the
  server. It decides when to send, what to speak, and when to stop speaking,
  because it's the only part that knows the transcript and what's playing.
- **The server facet** owns the helper process. It relays frames between the
  socket and the helper, and validates every text frame with the contract's
  schemas.
- **The worker facet** adds the `hands_free` prompt section while any page
  holds `alex.voice`.

### Why a process, not an addon

Swift can be embedded in Node as a Node-API addon, either with
[node-swift](https://github.com/kabiroberai/node-swift) or with `@_cdecl`
functions behind a small C++ addon. Alex doesn't do that, for four reasons:

- **Memory doesn't come back.** macOS can't unload a Swift library from a
  process, and Core ML keeps its caches until the process exits. An addon
  would keep about 1 GB in the server until Alex restarts. A helper gives all
  of it back when it exits.
- **Crashes stay contained.** A Core ML fault or a Swift `fatalError` in an
  addon would kill the server, and every conversation with it. A helper's
  crash only fails the voice session.
- **Plugins must reload.** A native addon loads once per process, so changing
  it would need a server restart. Reloading the `voice` plugin closes its
  native, which stops the helper, and the next session starts the new one.
- **No extra toolchain.** A helper builds with `swift build` alone. An addon
  also needs node-gyp or node-swift's build, and Node's headers.

The cost of the process boundary is copying frames through a pipe. Audio is
32 KB/s in and 48 KB/s out, so it's negligible. Another Node process hosting
the addon would solve the first three problems, but it's still a process,
with about 50 MB more than the Swift binary.

## The prompt section

The worker contributes this section only while an `alex.voice` holder
exists. Adding or removing it changes the system prompt, so the first turn
after a toggle misses the prompt cache. Every other turn keeps the same text.
Keep the text exactly as written, so it stays stable.

> The owner is using hands-free mode: they speak their messages and listen to
> your final answer instead of reading it. Their messages are transcribed
> speech, so read them for meaning, and ask when a name, a path, or a symbol
> may have been misheard. Write your final answer to be heard: one to three
> short sentences in plain English, without code, paths, markdown, or lists,
> saying what you did and what you need from the owner. Use English even when
> the owner spoke another language. Give details only when the owner asks.

## Speaking the answer

The page speaks when `active.running` goes from true to false while the mode
is on:

- **A new final answer.** The page reads the last `assistantText` item with
  `answer: true` from `toItems(view)` (`features/conversations/selectors.ts`).
  It is new if its `key` differs from the last answer's key when the run
  started. It's spoken through `speechText` (below).
- **No new answer, and the run failed** (`failure(live)` is set): the page
  says "The run failed."
- **No new answer, and the hook itself stopped the run** with the "stop"
  command: it says nothing.
- **No new answer otherwise:** "Done. Check the screen."

`apps/web/src/features/voice/speech-text.ts` exports
`speechText(markdown: string): string`. It parses with `unified` and
`remark-parse` plus `remark-gfm`, the parser `react-markdown` already uses.
Add `unified` and `remark-parse` to `apps/web/package.json` at the versions
the lockfile already resolves (`unified@11`, `remark-parse@11`). It walks the
mdast and:

- drops `code`, `table`, `image`, `imageReference`, `html`, and
  `footnoteDefinition` nodes,
- keeps the words of `link` and `linkReference` nodes, without the URL,
- keeps an `inlineCode` value without the backticks,
- keeps `text`, and ends each `heading`, `paragraph`, and `listItem` with a
  period when its text doesn't already end with `.`, `!`, `?`, or `:`,
- joins the blocks with spaces and collapses whitespace.

If the result is over 400 characters, it's cut after the last sentence end
(`.`, `!`, or `?` followed by a space) at or before 400 characters, or at 400
if there is none, and `" More on the screen."` is appended. An empty result
becomes "Done. Check the screen."

The transcript renders answers as it always does.

## Protocol

### `plugins/voice/contract.ts`

The page imports this file as `@plugins/voice/contract`, like
`@plugins/resources/contract`.

```ts
import {
  bool,
  conversationHost,
  lit,
  num,
  obj,
  oneOf,
  opt,
  remote,
  str,
  union,
  type Static,
} from "@alex/app/v1";

/** Held by a page while hands-free is on: the worker adds the hands-free prompt section. */
export const Voice = remote("alex.voice", {
  version: 1,
  params: { conversation: str() },
  hostAddress: conversationHost,
  variants: { owner: { state: {}, methods: {} } },
});

/** The plugin socket's path. */
export const VOICE_PATH = "/voice";
/** Binary frames from the page: PCM16 little-endian, mono, 16 kHz, at most this many bytes. */
export const MAX_AUDIO_FRAME = 64 * 1024;

/** Text frames the page sends. */
export const clientFrame = union([
  /** Opens the session: the server builds and starts the helper, which loads the models, then answers `ready`. */
  obj({ type: lit("start") }),
  /** Speaks `text`, replacing any current speech. */
  obj({
    type: lit("speak"),
    id: str({ min: 1, max: 64 }),
    text: str({ min: 1, max: 2_000 }),
  }),
  /** Stops the current speech now. */
  obj({ type: lit("silence") }),
  /** Whether the page is playing audio: raises the speech-start threshold (decision 14). */
  obj({ type: lit("playing"), on: bool() }),
]);
export type ClientFrame = Static<typeof clientFrame>;

/** Text frames the server sends. Binary frames are PCM16 little-endian, mono, 24 kHz, of the current `speak`. */
export const serverFrame = union([
  obj({
    type: lit("preparing"),
    stage: oneOf(["build", "download", "compile"]),
    /** 0–1 while downloading; absent when unknown. */
    progress: opt(num({ min: 0, max: 1 })),
  }),
  obj({ type: lit("ready") }),
  obj({ type: lit("speech_start") }),
  obj({ type: lit("speech_end") }),
  /** One utterance. Never empty. */
  obj({ type: lit("transcript"), text: str({ min: 1 }) }),
  /** The last audio frame of `speak` `id` was sent; absent after `silence` or a newer `speak`. */
  obj({ type: lit("spoken"), id: str() }),
  /** Another device started a session; this socket closes next. */
  obj({ type: lit("taken_over") }),
  obj({
    type: lit("failed"),
    reason: oneOf(["unsupported", "build", "download", "helper"]),
    message: str(),
  }),
]);
export type ServerFrame = Static<typeof serverFrame>;
```

### Frames over stdio (`plugins/voice/frames.ts`)

The server and the helper exchange the same messages over the helper's stdin
and stdout. Each frame is:

| Bytes | Content                                                |
| ----- | ------------------------------------------------------ |
| 1     | Kind: `0` JSON text, `1` audio                         |
| 4     | Payload length, unsigned big-endian, at most 1,048,576 |
| n     | Payload: UTF-8 JSON, or PCM16 little-endian samples    |

- To the helper: every `clientFrame`, plus `{ "type": "end" }` when the
  session ends, and audio frames at 16 kHz.
- From the helper: every `serverFrame` except `taken_over` and the `build`
  stage, and audio frames at 24 kHz.
- `frames.ts` exports `encode(kind, payload): Buffer` and a
  `FrameDecoder` class whose `push(chunk: Buffer)` returns the complete
  frames in it and keeps a partial one for the next chunk. A length over the
  limit throws.
- `helperOutput` is `serverFrame` without `taken_over`. A frame that fails
  it is a `helper` failure.

## Implementation steps

Each step is one tested commit. Run format, typecheck, test, and build before
each one, as `AGENTS.md` says. Read `docs/architecture.md` first.

### Step 1: the Swift helper

Files, all under `apps/backend/plugins/voice/native/`:

- `Package.swift`: `swift-tools-version: 6.0`; platform `.macOS(.v15)`;
  dependency `.package(url: "https://github.com/FluidInference/FluidAudio",
  exact: "0.18.3")`; one executable target `alex-voice` at
  `Sources/AlexVoice` depending on product `FluidAudio`.
- `Package.resolved`: written by the first `swift build`, committed.
- `Sources/AlexVoice/main.swift`: `@main struct AlexVoice` with
  `static func main() async`. It parses `--models <dir>`, which is required.
- `Sources/AlexVoice/Frames.swift`: the frame codec, and a `Writer` actor
  that writes whole frames with `FileHandle.standardOutput.write(_:)`, so
  frames never interleave.
- `Sources/AlexVoice/Session.swift`: a `Session` actor holding the models and
  the speech state.

Behavior:

- **Input.** Reads `FileHandle.standardInput.bytes`, decodes frames, and
  hands each to the `Session`. When stdin closes, the process exits with 0,
  so a helper never outlives its server. Logs go to stderr, never stdout.
- **`start`.** Loads the models once per process, in order:
  1. `VadManager(config: .default, modelDirectory: <models>/vad)`,
  2. `AsrModels.downloadAndLoad(to: <models>/asr, version: .ultra,
     progressHandler:)`, then `AsrManager(config: .default)` and
     `loadModels(_:)`,
  3. `PocketTtsSmallManager(model: .english18m)` and
     `initialize(directory: <models>/tts, progressHandler:)`.

  While downloading, it sends `preparing { stage: "download", progress }` at
  most every 250 ms. Then it sends `preparing { stage: "compile" }` before
  each load, because Core ML's first compile can take minutes. Once
  everything is loaded, it sends `ready`. A `start` after the models loaded
  sends `ready` at once.
  - A download error sends `failed { reason: "download" }`.
  - Any other load error sends `failed { reason: "helper" }`.
  - In both cases the helper stays up, so the next `start` tries again.
  - Check each FluidAudio signature against the `v0.18.3` sources before
    writing the call. The directory layout FluidAudio expects under each
    directory is its own.
- **Audio.** Converts PCM16 to `Float` (÷ 32,768). It accumulates 4,096
  samples and runs `processStreamingChunk(_:state:config:)` with a
  `VadSegmentationConfig` whose `minSilenceDuration` is 0.8 and
  `minSpeechDuration` is 0.25.
  - It keeps the previous hop as pre-roll. On a `speechStart` event it sends
    `speech_start` and starts a segment buffer with the pre-roll.
  - While the page reports `playing`, a start is reported only when the next
    hop's probability is also at least the config's threshold. Otherwise the
    start is dropped and the VAD state reset.
  - On `speechEnd` it sends `speech_end`, transcribes the segment with
    `AsrManager.transcribe(_:decoderState:)` using a fresh decoder state, and
    sends `transcript` with the trimmed text, unless it's empty.
  - Transcription runs in its own `Task`, so detection continues during it.
  - A segment longer than 30 s is ended there, as if silence came.
  - Audio before `ready` is dropped.
- **`speak`.** Cancels any current speech. It runs
  `synthesizeStreaming(text:)` in a `Task`, sends each frame's samples as
  PCM16 (clamped, × 32,767) in one audio frame, then sends `spoken { id }`.
  `silence`, a new `speak`, and `end` cancel the task, and a cancelled task
  sends no `spoken`.
- **`end`.** Cancels speech and transcription, clears the segment, and resets
  the VAD state and `playing`. The models stay loaded.

`apps/backend/scripts/voice-try.ts`, run with `npm run voice:try --
<file.wav>`:

- Add `"voice:try": "tsx scripts/voice-try.ts"` to `apps/backend/package.json`,
  and `"voice:try": "npm run voice:try -w @alex/backend --"` to the root.
- It builds the helper with step 2's `build.ts`, or with `swift build`
  directly if step 2 hasn't landed (move it to `build.ts` in step 2). It
  starts the helper with `--models <ALEX_HOME>/voice/models`, using the same
  `ALEX_HOME` default as `src/config.ts`.
- It sends `start` and waits for `ready`, printing each `preparing`.
- It reads a WAV that must be 16 kHz, mono, 16-bit; refuse anything else. The
  help text says to convert with `afconvert -f WAVE -d LEI16@16000 -c 1 in.m4a
  out.wav`. It sends the samples in 100 ms frames at real-time pace, then
  1.5 s of zeros, and prints every transcript.
- It sends `speak` with "I renamed the hook and the tests pass. Should I
  commit?", and writes the audio to `/tmp/voice-try.wav` at 24 kHz.
- It prints:
  - the load time from `start` to `ready`,
  - the delay from the end of speech to `transcript`,
  - the time to the first speech frame and the total speech time,
  - the helper's resident memory after `ready` and its peak, sampled every
    200 ms with `ps -o rss= -p <pid>`.

The helper is exercised independently with `npm run voice:try -- <file.wav>`.
The command uses the model cache for the configured `ALEX_HOME`; set it to a
temporary directory to measure a cold model load without touching your home.

There's no automated test: CI doesn't build Swift or download models. Step 2
tests the protocol against a fake helper. Run `voice:try` on the owner's Mac
twice, once fresh and once with the models cached. Put the numbers in the
commit message, and apply decision 9's fallback if needed.

### Step 2: the `voice` server plugin

Files under `apps/backend/plugins/voice/`:

- `package.json`: `{ "name": "@alex/voice", "private": true, "type": "module" }`.
- `contract.ts`, from [Protocol](#protocol).
- `frames.ts`.
- `build.ts`.
- `helper.ts`.
- `server.ts`.

Host wiring, the only change outside the plugin:

- `ServerInfo` in `src/app/v1/server.ts` goes to `version: 3` and gains
  `voiceHelper: nullable(str())` and `voiceIdleMs: int()`.
- `src/config.ts` reads `ALEX_VOICE_HELPER` (non-empty, via `nonEmpty`) into
  `Config.voiceHelper`.
- `createServer` gains the option `voiceIdleMs` (default 300,000) and serves
  both values.
- `test/support/chord.ts`'s `infoFacet` serves `voiceHelper: null` and
  `voiceIdleMs: 300_000`.
- `test/support/workers.ts` passes `voiceHelper` and `voiceIdleMs` through.

`build.ts` exports `ensureHelper(home, nativeDir, onBuild): Promise<string>`,
which returns the binary's path:

- If the platform isn't `darwin`, or `swift --version` fails, it throws
  `unsupported` with decision 11's message.
- It hashes, sorted by path, `Package.swift`, `Package.resolved`, and every
  file under `Sources/`, with SHA-256, using the first 16 hex characters. A
  `.build` folder is never read.
- If `<home>/cache/voice/<hash>/alex-voice` exists, it answers that.
- Otherwise it calls `onBuild()` and runs `swift build -c release
  --package-path <nativeDir> --scratch-path <home>/cache/voice/build` with a
  20-minute timeout. Then it copies `<scratch>/release/alex-voice` to
  `<home>/cache/voice/<hash>/alex-voice` through a temporary name and a
  rename.
- It removes other `<home>/cache/voice/<hash>` folders except the newest
  previous one.
- A failure throws `build` with the last 4 KiB of output.
- Builds run one at a time, through a promise kept by the caller's native
  object, not in module scope.
- The scratch path is outside the plugin folder, so the build never marks the
  plugin dirty.

`helper.ts`: the helper manager, a plain class used by the native in
`server.ts`.

- `attach(sink)` starts a session. `sink` has `send(frame: ServerFrame)`,
  `audio(pcm: Buffer)`, and `close()`. It returns `{ input(frame), audio(pcm),
  end() }`.
- **One session at a time.** A new `attach` sends `taken_over` to the
  previous sink, closes it, and sends `end` to the helper.
- **On `start`.** If `voiceHelper` is set, it spawns that command through
  `/bin/sh -c`. Otherwise it awaits `ensureHelper` (sending `preparing {
  stage: "build" }` from `onBuild`) and spawns the binary with `["--models",
  "<home>/voice/models"]`, using `spawn` from `node:child_process` with
  `stdio: ["pipe", "pipe", "pipe"]`. It creates `<home>/voice/models` with
  `privateDirectory`. It keeps the last 4 KiB of stderr and forwards `start`.
- **A helper that's already running** is reused, and `start` is forwarded.
- **A helper that exits** while a session is attached sends `failed {
  reason: "helper", message: <stderr tail> }` to it. The next `start` spawns
  it again.
- **Idle.** When a session ends, a timer of `voiceIdleMs` starts. When it
  fires, the helper's stdin is closed. If the helper hasn't exited after 5 s,
  it gets `SIGTERM`, and after 5 s more `SIGKILL`. A new `attach` clears the
  timer.
- **`close()`**, called by the native's close on reload or shutdown, ends the
  session and stops the helper the same way, without the idle wait.
- `unsupported` and `build` errors become `failed` frames with those
  reasons.

`server.ts`:

- A host-lifetime object `local("alex.voice-helper", { version: 1, params:
  {}, members: {} })`. Host-lifetime objects start with the host and may
  contribute to registries.
- Its factory reads `ServerInfo` for `home`, `voiceHelper`, and
  `voiceIdleMs`. It opens the manager in `self.open`, with `close()` as the
  native's close, and passes `pluginFile("native")` (from
  `@earendil-works/chord/plugins`) as `nativeDir`.
- It contributes `Http` with `sockets: { [VOICE_PATH]: handler }`. Use the
  contribution's largest-frame option to set `MAX_AUDIO_FRAME`.
- The handler `(socket, _request, ctx)`:
  1. Calls `requireOwner(ctx.principal)`.
  2. Attaches with a sink over `socket`: text frames are `JSON.stringify`,
     audio frames are binary, and `close()` is `socket.close(1000)`.
  3. Parses each incoming text frame as JSON, then with `clientFrame`.
     Invalid JSON or a schema failure closes with 1008.
  4. Passes binary frames through as audio. A binary frame before `start`,
     or larger than `MAX_AUDIO_FRAME`, closes with 1008.
  5. Calls `end()` when the socket closes.
- Chord's plugin sockets already refuse anonymous upgrades with 401, check
  the `Origin` header, and run the handler as the admitted principal.

Tests, in `apps/backend/test/voice/voice.test.ts`:

- `test/support/fake-voice-helper.ts` is run as `ALEX_VOICE_HELPER="node
  --import tsx <path>"`. It speaks the frames:
  - `start` sends `preparing { stage: "download", progress: 0.5 }`, then
    `ready`.
  - An audio frame with any non-zero sample counts as speech: the first one
    sends `speech_start`. After speech, 0.8 s worth of zero samples (12,800)
    sends `speech_end`, then a `transcript` whose text is `"utterance <n>"`,
    counting from 1.
  - `speak` sends two audio frames of 1,920 samples, then `spoken`.
  - If the environment has `FAKE_VOICE_CRASH=1`, it exits with code 3 on the
    first audio frame, after writing "boom" to stderr.
- Each test runs `createServer` with `listen: true` on port 0, as
  `server.test.ts` does. It gets an owner cookie through
  `server.access.issueToken()` and `POST /owner`, and opens a `ws` WebSocket
  to `/voice` with `Cookie` and a matching `Origin`.
- The cases:
  - A socket without a cookie is refused with 401.
  - `start` answers `preparing`, then `ready`. Speech, then silence, gives
    `speech_start`, `speech_end`, and `transcript { text: "utterance 1" }`.
  - `speak` answers two binary frames, then `spoken` with its `id`.
  - An invalid text frame closes the socket with 1008.
  - A second socket's `start` sends `taken_over` to the first, which closes.
  - With `FAKE_VOICE_CRASH=1`, the session gets `failed { reason: "helper" }`
    with "boom" in the message. A new socket's `start` then answers `ready`.
  - With `voiceIdleMs: 100`, the helper's process has exited 1 s after the
    last socket closes. Have the fake helper write its pid to a file named
    by `FAKE_VOICE_PID` and check it with `process.kill(pid, 0)`.
- The WebSocket transport rejects oversized messages with 1009 before the
  plugin sees them; other protocol violations close with 1008.
- `test/voice/build.test.ts` covers `ensureHelper`'s hash, so a source change
  gives a new hash and `.build` is ignored, with a fake `nativeDir`. It
  doesn't run Swift.

### Step 3: the prompt section in the worker

Files: `plugins/voice/worker.ts` and `plugins/voice/prompt.ts`.

- `prompt.ts` exports `HANDS_FREE_PROMPT`, the text in
  [The prompt section](#the-prompt-section), and
  `handsFreeExtension()`. That's `defineExtension({ name: "alex.voice",
  sections: [section("hands_free", () => HANDS_FREE_PROMPT)] })` from
  `@earendil-works/pi-durable`, as `plugins/developer/tool.ts` does.
- `worker.ts` follows the pattern in `plugins/files/worker.ts`, where
  `ConversationFiles` with `watch` holds `FilesData`:
  - A host-lifetime `VoiceData = local("alex.voice-data", { version: 1,
    params: {}, members: { hold: method(obj({})), unhold: method(obj({})) }
    })`. It keeps a holder count and `extensions =
    self.writable<Readonly<Record<string, Extension>>>({})`, and contributes
    `self.contribute(Extensions, extensions)`, as
    `plugins/developer/worker.ts` does.
    - `hold` increments the count, and on 0 → 1 sets `{ "alex.voice":
      handsFreeExtension() }`.
    - `unhold` (Chord reserves `release`) decrements, never below 0, and on
      1 → 0 sets `{}`.
  - `host.serve(Voice, (_params, principal, self) => …)` calls
    `requireOwner(principal)` and gets `VoiceData`. It calls
    `self.open(async (ctx) => { await data.hold({},
    withoutAbortSignal(ctx)); return null; }, async (_, _reason, ctx) => {
    await data.unhold({}, ctx); })` and returns `{ variant: "owner",
    members: {} }`.
  - Chord ends a remote object when its last holder releases it, which runs
    the close.
- Test, in `test/voice/prompt.test.ts`, using `workerFixture` with a faux
  response factory as `responses`:
  `[(context) => fauxAssistantMessage(context.systemPrompt?.includes("hands-free mode") ? "on" : "off"), …]`.
  Create a conversation, which gives "off". Hold `Voice` from the test
  client with `client.hold(Voice, { conversation }, ctx)`, wait for it to be
  live, and send: the answer is "on". Release it, send again: "off". Check
  the faux `TranscriptContext` field name in pi-ai's `dist/types.d.ts`
  before writing the factory.

### Step 4: the page

Files under `apps/web/src/features/voice/`.

**`capture.ts` and `capture-worklet.ts`**

- `startCapture(context: AudioContext, onFrame: (pcm: ArrayBuffer) => void,
  onLevel: (rms: number) => void): Promise<() => void>`.
- It calls `getUserMedia({ audio: { echoCancellation: true,
  noiseSuppression: true, autoGainControl: true, channelCount: 1 } })`.
- It sets `navigator.audioSession.type = "play-and-record"` when
  `navigator.audioSession` exists (Safari 16.4+), so iOS keeps playback on
  the speaker while recording.
- It loads the worklet with `context.audioWorklet.addModule`. A Vite
  `?worker&url` import compiles the TypeScript into a same-origin JavaScript
  asset that `script-src 'self'` allows.
- The worklet downsamples from `context.sampleRate` to 16 kHz by averaging
  each output sample's input span, converts to PCM16, and posts 1,600-sample
  (100 ms) frames with their RMS.
- The returned function stops the tracks and disconnects the nodes.

**`player.ts`**

- A `Player` class over the shared `AudioContext`.
- `play(id)` starts a stream. `push(pcm: ArrayBuffer)` decodes 24 kHz PCM16
  into an `AudioBuffer` (`createBuffer(1, n, 24000)`) and schedules it at
  `max(now, end of previous)`. `finish(id)` marks the stream complete.
- It reports `onPlaying(boolean)` when the first buffer starts and when the
  last scheduled buffer of a finished stream ends.
- `stop()` stops every scheduled source and clears the stream.
- `tone("sent" | "done")` plays a 120 ms sine through a gain envelope: 880
  Hz for sent, and 660 Hz then 880 Hz for done.

**`socket.ts`**

- `VoiceSocket` opens `new WebSocket(new URL(VOICE_PATH,
  location.origin.replace(/^http/, "ws")))` with `binaryType =
  "arraybuffer"`. It sends `start` on open.
- It parses text frames with `serverFrame`, dropping any that fail, and
  passes binary frames to the player.
- On an unexpected close it reconnects with `retryDelay` from `outbox.ts`
  and gives up after `GIVE_UP` attempts, which is a `failed` with reason
  `helper` and "Lost the connection to Alex." A close after `taken_over` or
  `stop()` doesn't reconnect.

**`machine.ts`**

A pure reducer: `step(state, event, now, nextId) → { state, effects }`.
`nextId` is a fresh ID that the hook makes with `crypto.randomUUID()`, used
when the step starts a speech. No timers, I/O, randomness, or React. It needs
these types:

```ts
type Phase =
  | {
      kind: "preparing";
      stage: "build" | "download" | "compile" | "connecting";
      progress?: number;
    }
  | { kind: "listening" } // idle, waiting for speech
  | { kind: "hearing"; carry: string } // speech in progress; carry = pending text it will append to
  | { kind: "pending"; text: string; deadline: number }
  | { kind: "working" } // the agent runs, nothing pending
  | { kind: "speaking"; id: string }
  | { kind: "failed"; message: string };
type State = {
  phase: Phase;
  running: boolean; // the agent's run, from active.running
  lastSpoken: string | null;
  stoppedByVoice: boolean;
};
type Event =
  | { type: "server"; frame: ServerFrame }
  | { type: "tick" } // the hook calls step with this when a deadline passes
  | { type: "cancel" } // the Cancel button
  | { type: "stop_speaking" } // the Stop button
  | { type: "run"; running: boolean; outcome?: string } // outcome: what to say when a run ended
  | { type: "played" }; // the player finished the current speech
type Effect =
  | { type: "send"; text: string }
  | { type: "stop_run" }
  | { type: "speak"; id: string; text: string }
  | { type: "silence" }
  | { type: "tone"; tone: "sent" | "done" };
```

The transitions:

| From                  | Event                               | To, and effects                                                                                                                                                                                                              |
| --------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preparing`           | `preparing` frame                   | `preparing` with the new stage and progress                                                                                                                                                                                  |
| `preparing`           | `ready`                             | `working` if `running`, else `listening`                                                                                                                                                                                     |
| any                   | `failed` frame                      | `failed` with its message                                                                                                                                                                                                    |
| `listening`/`working` | `speech_start`                      | `hearing { carry: "" }`                                                                                                                                                                                                      |
| `pending`             | `speech_start`                      | `hearing { carry: text }`, the deadline dropped                                                                                                                                                                              |
| `speaking`            | `speech_start`                      | `hearing { carry: "" }`, effect `silence`                                                                                                                                                                                    |
| `hearing`             | `transcript` that is a command      | "cancel": `listening`/`working`. "stop": the same, plus `stop_run` and `stoppedByVoice = true`. "repeat": `speaking` with `lastSpoken`, or `listening`/`working` when null                                                   |
| `hearing`             | `transcript` (text)                 | `pending { text: carry ? carry + " " + text : text, deadline: now + 1500 }`                                                                                                                                                  |
| `hearing`             | `speech_end` with no transcript yet | unchanged; the transcript follows                                                                                                                                                                                            |
| `pending`             | `tick` at or after `deadline`       | `working`, effects `send(text)` and `tone("sent")`                                                                                                                                                                           |
| `pending`             | `cancel`                            | `listening`/`working`                                                                                                                                                                                                        |
| `speaking`            | `stop_speaking` or `played`         | `listening`/`working`; `stop_speaking` adds `silence`                                                                                                                                                                        |
| any but `failed`      | `run { running: false, outcome }`   | `tone("done")`. If `outcome` is set and the phase is `listening` or `working`: `speaking` with `speak(outcome)` and `lastSpoken = outcome`. In `hearing` or `pending`, the outcome is dropped, because the owner is talking. |

- "`listening`/`working`" means `working` if `running`, else `listening`.
- An empty transcript never arrives (the helper drops it). If recognition
  returns nothing after speech ends, the page returns to listening after
  four seconds, or resumes the countdown for text already recognized.
- A transcript that arrives in any phase but `hearing` is treated as if
  `hearing { carry: "" }` came first.
- Every `speak` effect, and the `speaking` phase it starts, uses `nextId`.

**`use-hands-free.ts`**

`useHandsFree({ active, send, disabledReason })` returns `{ on, phase,
level, toggle, cancel, stopSpeaking }`, and owns the side effects.

- `toggle()` on, inside the tap handler:
  - creates the `AudioContext` and calls `resume()` (iOS requires both in the
    tap),
  - starts capture,
  - opens the socket,
  - requests `navigator.wakeLock.request("screen")` when available,
  - and holds `Voice` for `active.id` with `useOptionalHold(Voice, on ?
    { conversation: active.id } : undefined)` from `lib/chord.ts`.

  Off releases all of them in reverse order.
- It sends audio frames to the socket only in `listening`, `hearing`,
  `pending`, `working`, and `speaking`.
- **Effects.**
  - `send` calls `send(text, "steer")`, the same function the composer gets
    from `use-workspace.ts`, which goes through `outbox.ts`. When
    `disabledReason` is set, it doesn't send: it speaks "I can't send right
    now." and keeps the text in the bar.
  - `stop_run` calls `active.stop()`.
  - `speak` calls `player.play(id)` and sends `speak`.
  - `silence` calls `player.stop()` and sends `silence`.
  - `tone` calls `player.tone`.
  - The player's `onPlaying` sends `playing`, and its end dispatches
    `played`.
- **Run ends.** It dispatches `run` whenever `active.running` changes. On
  the change to false it computes `outcome` as in [Speaking the
  answer](#speaking-the-answer), using the replica's view through
  `useReplicaState`, as `composer.tsx` does. It remembers the last answer's
  key when `running` becomes true, and resets `stoppedByVoice`.
- **Ticks.** For a `pending` phase, a `setTimeout` to its deadline
  dispatches `tick`.
- **Turning off by itself.** The mode turns off on `visibilitychange` to
  `hidden`, on `taken_over`, and on unmount. The composer is keyed by
  conversation, so switching conversations unmounts it.

**`speech-text.ts`**, as described in
[Speaking the answer](#speaking-the-answer).

**Composer (`components/composer.tsx`)**

- The composer calls `useHandsFree({ active, send: submit, disabledReason })`.
- An icon button with `AudioLines` from `lucide-react`, `aria-label="Hands-free"`,
  and `aria-pressed={on}`, sits before **Send** in the `InputGroupAddon`. It
  shows only when `active.id` is set.
- While on, a `HandsFreeBar`
  (`components/hands-free-bar.tsx`) above the form shows:

  | Phase       | Text                                                                                                                                                                     | Buttons                |
  | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
  | `preparing` | "Building the voice helper…", "Downloading voice models… 42%", or "Preparing voice models…", plus "First time only, this can take a few minutes." for build and download | **Off**                |
  | `listening` | "Listening", with a level meter from `level`                                                                                                                             | **Off**                |
  | `hearing`   | "Listening…", with the meter                                                                                                                                             | **Off**                |
  | `pending`   | The text, and "Sending…"                                                                                                                                                 | **Cancel**             |
  | `working`   | "Agent working…"                                                                                                                                                         | **Off**                |
  | `speaking`  | "Speaking…"                                                                                                                                                              | **Stop**               |
  | `failed`    | The message                                                                                                                                                              | **Try again**, **Off** |
  - Use shadcn `Button` and `Badge` from `components/ui/`.
  - The text is in a `role="status"` region with `aria-live="polite"`.
  - The meter is a `<progress>` like the context meter, `aria-hidden`.
  - **Try again** turns the mode off and on again.
  - Typing and sending in the composer still work while the mode is on.

**Tests beside the modules**

- `speech-text.test.ts`: a fenced code block is dropped; a link keeps its
  words; inline code keeps its text; list items become sentences; a 600-
  character answer is cut at a sentence end and ends with "More on the
  screen."; code alone gives "Done. Check the screen."
- `machine.test.ts`:
  - The countdown sends at the deadline.
  - Speech during `pending` appends: "rename the hook" + "in composer" sends
    "rename the hook in composer".
  - "Cancel." drops the pending text.
  - "stop" gives `stop_run`, and the next run end says nothing.
  - "repeat" speaks `lastSpoken`.
  - Speech during `speaking` gives `silence`.
  - A run end with an outcome speaks it in `listening`, and doesn't in
    `pending`.
- `components/hands-free-bar.test.tsx` (happy-dom): each phase's text and
  buttons, and **Cancel** calls `cancel`.

### Step 5: docs and the phone check

- `docs/architecture.md`: a new section, "Hands-free mode talks through a
  local helper". It covers:
  - decisions 9–16,
  - the frames and the session lifecycle,
  - the prompt section and its cache cost,
  - why the models run in their own process.
- `docs/configuration.md`:
  - `ALEX_VOICE_HELPER` in the environment table.
  - In "Files in `ALEX_HOME`": `voice/models/`, the FluidAudio model cache,
    and `cache/voice/`, the helper build.
- `docs/storage.md`: inventory rows for `voice/models/` (a derived model
  cache, downloaded again when missing) and `cache/voice/` (a derived build,
  rebuilt when missing). There's no table, state, or doc. Commit message:
  "new derived caches in `ALEX_HOME`; no stored data changes."
- `docs/operations.md`, a "Hands-free mode" section:
  - It needs the Xcode command line tools (`xcode-select --install`).
  - The first use builds the helper, downloads about 1 GB of models, and
    compiles them for the Neural Engine. That can take several minutes.
  - The microphone needs HTTPS, such as Tailscale Serve.
  - To free the space, delete `~/.alex/voice` and `~/.alex/cache/voice`.
    Core ML also keeps compiled models under `~/Library/Caches/alex-voice`.

## Verification

Measured with `voice:try` on Apple silicon, macOS 26.6.2, using 16 kHz WAVs
generated for the test. Ready time excludes the Swift build. Transcription
latency starts at the helper's `speech_end` event.

| Run                        |   Ready | Transcription | First TTS frame / total | RSS at ready / peak |
| -------------------------- | ------: | ------------: | ----------------------: | ------------------: |
| Fresh model cache, English | 174.1 s |        272 ms |             58 / 868 ms |   149.7 / 668.8 MiB |
| Warm model cache, Spanish  |  0.81 s |        114 ms |             40 / 267 ms |    66.8 / 146.8 MiB |

Both recordings were transcribed correctly, and both runs produced a 24 kHz
WAV. Ultra stayed below 1 GB, so no recognition model fallback was needed.
On Chrome 158 with a mobile viewport and a simulated microphone, the built
page streamed audio through the worklet and the real helper, sent the
recognized message, spoke the prompt-aware faux reply, and turned mode off
on page exit. This does not verify a phone speaker, the Safari audio session,
or the real HTTPS proxy.

## Manual check

On an iPhone through Tailscale Serve, which also completes the roadmap's
"real HTTPS proxy" check. Note the commit, the iOS version, and each result
in the commit message.

1. The first enable builds, downloads, and compiles with progress, and the
   second enable is ready within a few seconds.
2. An English request with a pause mid-sentence is sent as one message, and
   the answer is spoken.
3. A Spanish request is transcribed correctly and gets an English answer.
4. "Rename `useOutbox` in `composer.tsx`" is transcribed closely enough for
   the agent to act on it.
5. Talking over an answer stops it. The answer playing on the phone's
   speaker doesn't stop itself.
6. "Cancel", "stop", and "repeat" work.
7. Locking the phone ends the mode, and unlocking shows it off.
8. Activity Monitor shows the helper's memory while active, and that it
   exits 5 minutes after the mode turns off.

## Risks

- **Echo on iOS.** If Safari's echo cancellation doesn't keep the answer out
  of the mic, raise decision 14's threshold to three hops. If that fails
  too, the answer can only be interrupted with **Stop**, and the manual
  check says so.
- **FluidAudio moves fast.** The exact pin keeps builds reproducible.
  Upgrades are deliberate commits that rerun `voice:try`.
- **The first use is slow.** Building and Core ML compiling can take several
  minutes. The bar says so instead of looking stuck.

## Out of scope / later

- Streaming recognition with Parakeet EOU, for live text while speaking
  (English only).
- Boosting the project's own words (file and symbol names) with FluidAudio's
  CTC vocabulary boosting.
- Hands-free across conversations, and notifications from other
  conversations.
- Voice and speed settings, and voice cloning.
- Approvals by voice, once plan mode (roadmap item 4) lands.
- Linux, through a sherpa-onnx helper that speaks the same frames.
