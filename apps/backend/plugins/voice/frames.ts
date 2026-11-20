import { Buffer } from "node:buffer";

const LIMIT = 1_048_576;
const HEADER = 9;
type Kind = 0 | 1;

export function encode(session: number, kind: Kind, payload: Buffer): Buffer {
  if (payload.length > LIMIT) throw new Error("Voice frame too large");
  const frame = Buffer.allocUnsafe(HEADER + payload.length);
  frame[0] = kind;
  frame.writeUInt32BE(session, 1);
  frame.writeUInt32BE(payload.length, 5);
  payload.copy(frame, HEADER);
  return frame;
}

type Frame = { session: number; kind: Kind; payload: Buffer };

export function control(session: number, frame: object) {
  return encode(session, 0, Buffer.from(JSON.stringify(frame)));
}

export class FrameDecoder {
  #header = Buffer.alloc(HEADER);
  #size = 0;
  #frame: Frame | undefined;

  push(chunk: Buffer) {
    const frames: Frame[] = [];
    let offset = 0;
    while (offset < chunk.length) {
      if (!this.#frame) {
        const end = Math.min(offset + HEADER - this.#size, chunk.length);
        this.#size += chunk.copy(this.#header, this.#size, offset, end);
        offset = end;
        if (this.#size < HEADER) break;
        const kind = this.#header[0];
        const session = this.#header.readUInt32BE(1);
        const length = this.#header.readUInt32BE(5);
        if ((kind !== 0 && kind !== 1) || session === 0 || length > LIMIT)
          throw new Error("Invalid voice frame header");
        this.#frame = { session, kind, payload: Buffer.allocUnsafe(length) };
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
