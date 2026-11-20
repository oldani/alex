import { Buffer } from "node:buffer";

const LIMIT = 1_048_576;
const HEADER = 5;
type Kind = 0 | 1;

export function encode(kind: Kind, payload: Buffer): Buffer {
  if (payload.length > LIMIT) throw new Error("Voice frame too large");
  const frame = Buffer.allocUnsafe(HEADER + payload.length);
  frame[0] = kind;
  frame.writeUInt32BE(payload.length, 1);
  payload.copy(frame, HEADER);
  return frame;
}

export class FrameDecoder {
  #header = Buffer.alloc(HEADER);
  #size = 0;
  #frame: { kind: Kind; payload: Buffer } | undefined;

  push(chunk: Buffer) {
    const frames: Array<{ kind: Kind; payload: Buffer }> = [];
    let offset = 0;
    while (offset < chunk.length) {
      if (!this.#frame) {
        const end = Math.min(offset + HEADER - this.#size, chunk.length);
        this.#size += chunk.copy(this.#header, this.#size, offset, end);
        offset = end;
        if (this.#size < HEADER) break;
        const kind = this.#header[0];
        const length = this.#header.readUInt32BE(1);
        if ((kind !== 0 && kind !== 1) || length > LIMIT)
          throw new Error("Invalid voice frame header");
        this.#frame = { kind, payload: Buffer.allocUnsafe(length) };
        this.#size = 0;
      }

      const end = Math.min(
        offset + this.#frame.payload.length - this.#size,
        chunk.length,
      );
      this.#size += chunk.copy(this.#frame.payload, this.#size, offset, end);
      offset = end;
      if (this.#size === this.#frame.payload.length) {
        frames.push(this.#frame);
        this.#frame = undefined;
        this.#size = 0;
      }
    }
    return frames;
  }
}
