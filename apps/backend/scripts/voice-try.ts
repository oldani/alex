import { Buffer } from "node:buffer";
import { execFileSync, spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { compile } from "@alex/app/v1";
import { privateDirectory } from "@alex/app/v1/node";
import { ensureHelper } from "#plugins/voice/build.ts";
import { helperOutput, readSpeechAudio } from "#plugins/voice/contract.ts";
import { control, encode, FrameDecoder } from "#plugins/voice/frames.ts";
import { readConfig } from "#src/config.ts";

const output = compile(helperOutput);

const usage =
  "npm run voice:try -- <file.wav>\nConvert: afconvert -f WAVE -d LEI16@16000 -c 1 in.m4a out.wav";

function readWav(wav: Buffer) {
  if (
    wav.toString("ascii", 0, 4) !== "RIFF" ||
    wav.toString("ascii", 8, 12) !== "WAVE"
  )
    throw new Error(usage);
  let pcm: Buffer | undefined;
  let valid = false;
  for (let i = 12; i + 8 <= wav.length;) {
    const name = wav.toString("ascii", i, i + 4);
    const size = wav.readUInt32LE(i + 4);
    i += 8;
    if (i + size > wav.length) throw new Error("Truncated WAV");
    if (name === "fmt " && size >= 16) {
      valid =
        wav.readUInt16LE(i) === 1 &&
        wav.readUInt16LE(i + 2) === 1 &&
        wav.readUInt32LE(i + 4) === 16_000 &&
        wav.readUInt16LE(i + 14) === 16;
    }
    if (name === "data") pcm = wav.subarray(i, i + size);
    i += size + (size % 2);
  }
  if (!valid || !pcm?.length || pcm.length % 2 !== 0) throw new Error(usage);
  return pcm;
}

function speechWav(pcm: Buffer) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24_000, 24);
  header.writeUInt32LE(48_000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function run(file: string) {
  const pcm = readWav(await readFile(file));
  const { home } = readConfig(process.env);
  const native = fileURLToPath(
    new URL("../plugins/voice/native", import.meta.url),
  );
  const binary = await ensureHelper(home, native, () =>
    console.log("Building voice helper…"),
  );
  const models = join(home, "voice/models");
  await privateDirectory(models);
  const child = spawn(binary, ["--models", models], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const closed = new Promise((resolve) => child.once("close", resolve));
  const tag = 1;
  const send = (frame: object) => child.stdin.write(control(tag, frame));
  const started = performance.now();
  const elapsed = (from: number) => Math.round(performance.now() - from);
  let peak = 0;
  function rss() {
    try {
      const current = Number(
        execFileSync("ps", ["-o", "rss=", "-p", String(child.pid)], {
          encoding: "utf8",
        }).trim(),
      );
      peak = Math.max(peak, current);
      return (current / 1024).toFixed(1);
    } catch {
      return "unavailable";
    }
  }
  const sampleRss = setInterval(rss, 200);
  let speechEnd = 0;
  let synthesisStart = 0;
  const speech: Buffer[] = [];

  async function feed() {
    for (const input of [pcm, Buffer.alloc(48_000)]) {
      for (let i = 0; i < input.length; i += 3200) {
        if (child.stdin.destroyed) return;
        child.stdin.write(encode(tag, 1, input.subarray(i, i + 3200)));
        await setTimeout(100);
      }
    }
    synthesisStart = performance.now();
    send({
      type: "speak",
      id: "try",
      text: "I renamed the hook and the tests pass. Should I commit?",
    });
  }

  child.stdin.on("error", () => child.kill());
  send({ type: "start" });
  try {
    const decoder = new FrameDecoder();
    for await (const chunk of child.stdout) {
      for (const frame of decoder.push(Buffer.from(chunk))) {
        if (frame.kind === 1) {
          if (!speech.length)
            console.log(`First synthesis frame: ${elapsed(synthesisStart)} ms`);
          const audio = readSpeechAudio(frame.payload);
          if (frame.session !== tag || audio?.id !== "try")
            throw new Error("Unexpected speech frame");
          speech.push(Buffer.from(audio.pcm));
          continue;
        }
        const event: unknown = JSON.parse(frame.payload.toString("utf8"));
        if (!output.check(event)) throw new Error("Invalid helper response");
        switch (event.type) {
          case "preparing":
            console.log(event);
            break;
          case "ready":
            console.log(`Ready: ${elapsed(started)} ms, RSS: ${rss()} MiB`);
            void feed();
            break;
          case "partial":
            console.log("Partial:", event.text);
            break;
          case "speech_end":
            speechEnd = performance.now();
            break;
          case "transcript":
            console.log(`Transcript (+${elapsed(speechEnd)} ms):`, event.text);
            break;
          case "failed":
            throw new Error(JSON.stringify(event));
          case "spoken":
            console.log(`Synthesis total: ${elapsed(synthesisStart)} ms`);
            await writeFile(
              "/tmp/voice-try.wav",
              speechWav(Buffer.concat(speech)),
            );
            return;
        }
      }
    }
    throw new Error("Voice helper exited before finishing");
  } finally {
    clearInterval(sampleRss);
    console.log(`Peak RSS: ${(peak / 1024).toFixed(1)} MiB`);
    child.stdin.end();
    await closed;
  }
}

const file = process.argv[2];
if (!file) throw new Error(usage);
await run(file);
