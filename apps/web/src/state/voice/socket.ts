// Adapted from apps/web/src/features/voice/socket.ts.
import { compile } from "@alex/app/v1";
import {
  type ClientFrame,
  MAX_AUDIO_FRAME,
  readSpeechAudio,
  type ServerFrame,
  serverFrame,
  VOICE_PATH,
} from "@plugins/voice/contract";
import { GIVE_UP, retryDelay } from "@/state/outbox";

const output = compile(serverFrame);

export class VoiceSocket {
  #socket: WebSocket | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #attempts = 0;
  #stopped = false;

  constructor(
    private readonly events: {
      frame: (frame: ServerFrame) => void;
      audio: (frame: NonNullable<ReturnType<typeof readSpeechAudio>>) => void;
      reconnecting: () => void;
    },
  ) {
    this.#open();
  }

  send(frame: ClientFrame) {
    if (this.#socket?.readyState === WebSocket.OPEN)
      this.#socket.send(JSON.stringify(frame));
  }

  audio(pcm: ArrayBuffer) {
    const socket = this.#socket;
    if (
      socket?.readyState === WebSocket.OPEN &&
      socket.bufferedAmount < MAX_AUDIO_FRAME
    )
      socket.send(pcm);
  }

  stop() {
    this.#stopped = true;
    clearTimeout(this.#timer);
    this.#socket?.close();
    this.#socket = undefined;
  }

  #open() {
    const socket = new WebSocket(
      new URL(VOICE_PATH, location.origin.replace(/^http/, "ws")),
    );
    this.#socket = socket;
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      if (this.#socket === socket) this.send({ type: "start" });
    };
    socket.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (this.#socket !== socket) return;
      if (data instanceof ArrayBuffer) {
        const frame = readSpeechAudio(new Uint8Array(data));
        if (frame) this.events.audio(frame);
        return;
      }
      if (typeof data !== "string") return;
      let frame: unknown;
      try {
        frame = JSON.parse(data);
      } catch {
        return;
      }
      if (!output.check(frame)) return;
      if (frame.type === "ready") this.#attempts = 0;
      if (frame.type === "taken_over") this.stop();
      this.events.frame(frame);
    };
    socket.onclose = () => {
      if (this.#stopped || this.#socket !== socket) return;
      this.#socket = undefined;
      this.#retry();
    };
  }

  #retry() {
    if (this.#attempts >= GIVE_UP) {
      this.events.frame({
        type: "failed",
        reason: "helper",
        message: "Lost the connection to Alex.",
      });
      return;
    }
    this.events.reconnecting();
    this.#timer = setTimeout(
      () => {
        try {
          this.#open();
        } catch {
          this.#retry();
        }
      },
      retryDelay(this.#attempts++),
    );
  }
}
