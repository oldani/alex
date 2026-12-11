import {
  bool,
  conversationHost,
  compile,
  lit,
  num,
  obj,
  oneOf,
  opt,
  remote,
  str,
  union,
  type Static,
  type ConversationId,
} from "@alex/app/v1";

/** Held by a page while hands-free is on: the worker adds the hands-free prompt section. */
export const Voice = remote("alex.voice", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: { conversation: str<ConversationId>() },
  hostAddress: conversationHost,
  state: {},
  methods: {},
});

/** The plugin socket's path. */
export const VOICE_PATH = "/voice";
/** Binary frames from the page: PCM16 little-endian, mono, 16 kHz, at most this many bytes. */
export const MAX_AUDIO_FRAME = 64 * 1024;

const speechId = str({ min: 1, max: 64 });

/** Text frames the page sends. */
export const clientFrame = union([
  /** Opens the session: the server builds and starts the helper, which loads the models, then answers `ready`. */
  obj({ type: lit("start") }),
  /** Speaks `text`, replacing any current speech. */
  obj({
    type: lit("speak"),
    id: speechId,
    text: str({ min: 1, max: 2_000 }),
  }),
  /** Stops the current speech now. */
  obj({ type: lit("silence") }),
  /** Whether the page is playing audio: raises the speech-start threshold (decision 14). */
  obj({ type: lit("playing"), on: bool() }),
]);
export type ClientFrame = Static<typeof clientFrame>;

/** Text frames the server sends. Binary frames are PCM16 little-endian, mono, 24 kHz, of the current `speak`. */
const helperFrames = [
  obj({
    type: lit("preparing"),
    stage: oneOf(["download", "compile"]),
    /** 0–1 while downloading; absent when unknown. */
    progress: opt(num({ min: 0, max: 1 })),
  }),
  obj({ type: lit("ready") }),
  obj({ type: lit("speech_start") }),
  obj({ type: lit("speech_end") }),
  /** The current utterance so far, about once a second while it goes on. Its `transcript` replaces it. */
  obj({ type: lit("partial"), text: str({ min: 1 }) }),
  /** One utterance. Never empty. */
  obj({ type: lit("transcript"), text: str({ min: 1 }) }),
  /** The last audio frame of `speak` `id` was sent; absent after `silence` or a newer `speak`. */
  obj({ type: lit("spoken"), id: speechId }),
  obj({
    type: lit("failed"),
    reason: oneOf(["download", "helper"]),
    message: str(),
  }),
] as const;
export const helperOutput = union(helperFrames);
export type HelperFrame = Static<typeof helperOutput>;
export const serverFrame = union([
  ...helperFrames,
  obj({ type: lit("preparing"), stage: lit("build") }),
  obj({
    type: lit("failed"),
    reason: oneOf(["unsupported", "build"]),
    message: str(),
  }),
  obj({ type: lit("taken_over") }),
]);
export type ServerFrame = Static<typeof serverFrame>;

const idCheck = compile(speechId);
const utf8 = new TextDecoder("utf-8", { fatal: true });

/** Validate the binary envelope without decoding the speech ID. */
export function speechAudioOffset(payload: Uint8Array) {
  if (payload.byteLength < 5) return undefined;
  const length = new DataView(payload.buffer, payload.byteOffset, 2).getUint16(
    0,
  );
  const pcm = payload.byteLength - 2 - length;
  if (!length || length > 256 || pcm <= 0 || pcm % 2) return undefined;
  return 2 + length;
}

/** Synthesized audio: u16be id length, UTF-8 speak id, PCM16LE. */
export function readSpeechAudio(payload: Uint8Array) {
  const offset = speechAudioOffset(payload);
  if (offset === undefined) return undefined;
  try {
    const id = utf8.decode(payload.subarray(2, offset));
    return idCheck.check(id)
      ? { id, pcm: payload.subarray(offset) }
      : undefined;
  } catch {
    return undefined;
  }
}
