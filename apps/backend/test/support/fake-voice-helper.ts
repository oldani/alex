import { Buffer } from "node:buffer";
import { writeFileSync } from "node:fs";
import type { ServerFrame } from "#plugins/voice/contract.ts";
import { encode, FrameDecoder } from "#plugins/voice/frames.ts";

if (process.env.FAKE_VOICE_PID)
  writeFileSync(process.env.FAKE_VOICE_PID, String(process.pid));

const decoder = new FrameDecoder();
const send = (frame: ServerFrame) =>
  process.stdout.write(encode(0, Buffer.from(JSON.stringify(frame))));
let speaking = false;
let silence = 0;
let utterances = 0;

for await (const chunk of process.stdin) {
  for (const { kind, payload } of decoder.push(Buffer.from(chunk))) {
    if (kind === 1) {
      if (process.env.FAKE_VOICE_CRASH === "1") {
        process.stderr.write("boom");
        process.exit(3);
      }
      if (payload.some((byte) => byte !== 0)) {
        if (!speaking) send({ type: "speech_start" });
        speaking = true;
        silence = 0;
      } else if (speaking) {
        silence += payload.length / 2;
        if (silence >= 12_800) {
          speaking = false;
          send({ type: "speech_end" });
          send({ type: "transcript", text: `utterance ${++utterances}` });
        }
      }
      continue;
    }
    const value = JSON.parse(payload.toString("utf8"));
    switch (value.type) {
      case "start":
        send({ type: "preparing", stage: "download", progress: 0.5 });
        send({ type: "ready" });
        break;
      case "end":
        speaking = false;
        silence = 0;
        break;
      case "speak":
        process.stdout.write(encode(1, Buffer.alloc(3840)));
        process.stdout.write(encode(1, Buffer.alloc(3840)));
        send({ type: "spoken", id: value.id });
        break;
    }
  }
}
