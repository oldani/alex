import { Buffer } from "node:buffer";
import { writeFileSync } from "node:fs";
import type { HelperFrame } from "#plugins/voice/contract.ts";
import { control, encode, FrameDecoder } from "#plugins/voice/frames.ts";

if (process.env.FAKE_VOICE_PID)
  writeFileSync(process.env.FAKE_VOICE_PID, String(process.pid));

const decoder = new FrameDecoder();
const send = (tag: number, frame: HelperFrame) =>
  process.stdout.write(control(tag, frame));
let previous: number | undefined;
let speaking = false;
let silence = 0;
let utterances = 0;

for await (const chunk of process.stdin) {
  for (const { session, kind, payload } of decoder.push(Buffer.from(chunk))) {
    if (kind === 1) {
      if (process.env.FAKE_VOICE_CRASH === "1") {
        process.stderr.write("boom");
        process.exit(3);
      }
      if (payload.some((byte) => byte !== 0)) {
        if (!speaking) {
          send(session, { type: "speech_start" });
          send(session, { type: "partial", text: "utter" });
        }
        speaking = true;
        silence = 0;
      } else if (speaking) {
        silence += payload.length / 2;
        if (silence >= 12_800) {
          speaking = false;
          send(session, { type: "speech_end" });
          send(session, {
            type: "transcript",
            text: `utterance ${++utterances}`,
          });
        }
      }
      continue;
    }
    const value = JSON.parse(payload.toString("utf8"));
    switch (value.type) {
      case "start":
        // Simulate output already in flight after the server transferred ownership.
        if (previous && previous !== session) {
          send(previous, { type: "ready" });
          send(previous, { type: "transcript", text: "stale speech" });
          process.stdout.write(encode(previous, 1, speech("stale")));
        }
        previous = session;
        send(session, { type: "preparing", stage: "download", progress: 0.5 });
        send(session, { type: "ready" });
        break;
      case "end":
        speaking = false;
        silence = 0;
        break;
      case "speak":
        process.stdout.write(encode(session, 1, speech(value.id)));
        process.stdout.write(encode(session, 1, speech(value.id)));
        send(session, { type: "spoken", id: value.id });
        break;
    }
  }
}

function speech(id: string) {
  const header = Buffer.alloc(2);
  const bytes = Buffer.from(id);
  header.writeUInt16BE(bytes.length);
  return Buffer.concat([header, bytes, Buffer.alloc(3840)]);
}
