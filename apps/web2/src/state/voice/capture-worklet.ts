// Copied from apps/web/src/features/voice/capture-worklet.ts.
// The worklet runs in AudioWorkletGlobalScope, not in the window.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: typeof AudioWorkletProcessor,
): void;

class AlexCapture extends AudioWorkletProcessor {
  readonly #span = sampleRate / 16_000;
  #remaining = this.#span;
  #sum = 0;
  #energy = 0;
  #index = 0;
  #pcm = new ArrayBuffer(3200);
  #view = new DataView(this.#pcm);

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const value of channel) {
      let available = 1;
      // Keep fractional input samples at the edges of each 16 kHz output sample.
      while (available > 0) {
        const take = Math.min(available, this.#remaining);
        this.#sum += value * take;
        this.#remaining -= take;
        available -= take;
        if (this.#remaining > 1e-9) continue;
        const average = Math.max(-1, Math.min(1, this.#sum / this.#span));
        this.#sum = 0;
        this.#remaining = this.#span;
        this.#view.setInt16(
          this.#index * 2,
          Math.round(average * (average < 0 ? 32768 : 32767)),
          true,
        );
        this.#energy += average * average;
        if (++this.#index === 1600) {
          this.port.postMessage(
            { pcm: this.#pcm, rms: Math.sqrt(this.#energy / 1600) },
            [this.#pcm],
          );
          this.#pcm = new ArrayBuffer(3200);
          this.#view = new DataView(this.#pcm);
          this.#energy = 0;
          this.#index = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("alex-capture", AlexCapture);
export {};
