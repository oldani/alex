// Copied from apps/web/src/features/voice/player.ts.
export class Player {
  #stream:
    | {
        id: string;
        finished: boolean;
        end: number;
        sources: Set<AudioBufferSourceNode>;
      }
    | undefined;
  #tones = new Set<OscillatorNode>();
  #toneEnd = 0;
  #playing = false;

  constructor(
    private readonly context: AudioContext,
    private readonly onPlaying: (playing: boolean) => void,
    private readonly onPlayed: () => void,
  ) {}

  play(id: string) {
    this.stop();
    this.#stream = { id, finished: false, end: 0, sources: new Set() };
  }

  push({ id, pcm }: { id: string; pcm: Uint8Array }) {
    const stream = this.#stream;
    if (!stream || stream.finished || stream.id !== id) return;
    const { context } = this;
    const samples = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const buffer = context.createBuffer(1, pcm.byteLength / 2, 24_000);
    const output = buffer.getChannelData(0);
    for (let i = 0; i < output.length; i++)
      output[i] = samples.getInt16(i * 2, true) / 32768;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const start = Math.max(context.currentTime, stream.end, this.#toneEnd);
    stream.end = start + buffer.duration;
    stream.sources.add(source);
    source.onended = () => {
      source.disconnect();
      stream.sources.delete(source);
      this.#finishIfDrained();
    };
    source.start(start);
    this.#report();
  }

  finish(id: string) {
    if (this.#stream?.id !== id) return;
    this.#stream.finished = true;
    this.#finishIfDrained();
  }

  #finishIfDrained() {
    if (this.#stream?.finished && this.#stream.sources.size === 0) {
      this.#stream = undefined;
      this.#report();
      this.onPlayed();
    }
  }

  stop() {
    const stream = this.#stream;
    this.#stream = undefined;
    for (const source of stream?.sources ?? []) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.#report();
  }

  tone(kind: "sent" | "done") {
    const { context } = this;
    const start = Math.max(context.currentTime, this.#toneEnd);
    const end = start + 0.12;
    this.#toneEnd = end;
    const oscillator = context.createOscillator();
    const volume = context.createGain();
    oscillator.frequency.setValueAtTime(kind === "done" ? 660 : 880, start);
    if (kind === "done") oscillator.frequency.setValueAtTime(880, start + 0.06);
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(0.12, start + 0.015);
    volume.gain.linearRampToValueAtTime(0, end);
    oscillator.connect(volume).connect(context.destination);
    this.#tones.add(oscillator);
    oscillator.onended = () => {
      oscillator.disconnect();
      volume.disconnect();
      this.#tones.delete(oscillator);
      this.#report();
    };
    oscillator.start(start);
    oscillator.stop(end);
    this.#report();
  }

  #report() {
    const playing = Boolean(this.#tones.size || this.#stream?.sources.size);
    if (playing === this.#playing) return;
    // Between buffers of an unfinished stream, keep echo protection on.
    if (
      !playing &&
      this.#stream &&
      this.#stream.end > 0 &&
      !this.#stream.finished
    )
      return;
    this.#playing = playing;
    this.onPlaying(playing);
  }
}
