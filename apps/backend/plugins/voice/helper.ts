import { Buffer } from "node:buffer";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { join } from "node:path";
import { compile } from "@alex/app/v1";
import { privateDirectory } from "@alex/app/v1/node";
import { BuildError, ensureHelper } from "./build.ts";
import {
  type ClientFrame,
  helperOutput,
  speechAudioOffset,
  type ServerFrame,
} from "./contract.ts";
import { control, encode, FrameDecoder } from "./frames.ts";

type Sink = {
  send(frame: ServerFrame): void;
  audio(payload: Buffer): void;
  close(): void;
};
type Lease = { tag: number; sink: Sink };
type Helper = {
  child: ChildProcessWithoutNullStreams;
  closed: Promise<void>;
  stopping: boolean;
};
const output = compile(helperOutput);
const building = { type: "preparing", stage: "build" } satisfies ServerFrame;

export class HelperManager {
  #lease: Lease | undefined;
  #lastTag = 0;
  #helper: Helper | undefined;
  #opening: Promise<void> | undefined;
  #building = false;
  #idle: ReturnType<typeof setTimeout> | undefined;
  #lifetime = new AbortController();

  constructor(
    private readonly options: {
      home: string;
      nativeDir: string;
      command: string | null;
      idleMs: number;
    },
    private readonly buildHelper = ensureHelper,
  ) {}

  attach(sink: Sink) {
    const old = this.#lease;
    this.#lastTag = (this.#lastTag % 0xffff_ffff) + 1;
    const lease = { tag: this.#lastTag, sink };
    clearTimeout(this.#idle);
    this.#lease = lease;
    if (old) {
      old.sink.send({ type: "taken_over" });
      this.#write(old, { type: "end" });
      old.sink.close();
    }
    this.#start();
    return {
      input: (frame: Exclude<ClientFrame, { type: "start" }>) => {
        if (this.#lease === lease) this.#write(lease, frame);
      },
      audio: (pcm: Buffer) => {
        const stdin = this.#helper?.child.stdin;
        if (
          this.#lease === lease &&
          stdin?.writable &&
          !stdin.writableNeedDrain
        )
          stdin.write(encode(lease.tag, 1, pcm));
      },
      end: () => {
        if (this.#lease !== lease) return;
        this.#lease = undefined;
        this.#write(lease, { type: "end" });
        this.#idle = setTimeout(() => void this.#stop(), this.options.idleMs);
        this.#idle.unref();
      },
    };
  }

  async close() {
    this.#lifetime.abort();
    clearTimeout(this.#idle);
    const lease = this.#lease;
    this.#lease = undefined;
    lease?.sink.close();
    await Promise.all([this.#opening, this.#stop()]);
  }

  #write(lease: Lease, frame: ClientFrame | { type: "end" }) {
    const stdin = this.#helper?.child.stdin;
    if (stdin?.writable) stdin.write(control(lease.tag, frame));
  }

  #start() {
    if (!this.#lease || this.#lifetime.signal.aborted) return;
    if (this.#helper) {
      // The close callback starts the newest lease after an idle shutdown.
      this.#write(this.#lease, { type: "start" });
    } else {
      if (this.#building) this.#lease.sink.send(building);
      this.#opening ??= this.#open();
    }
  }

  async #invocation(): Promise<[string, string[]]> {
    const { home, nativeDir, command } = this.options;
    if (command) return ["/bin/sh", ["-c", `exec ${command}`]];
    const binary = await this.buildHelper(
      home,
      nativeDir,
      () => {
        this.#building = true;
        this.#lease?.sink.send(building);
      },
      this.#lifetime.signal,
    );
    const models = join(home, "voice/models");
    await privateDirectory(models);
    return [binary, ["--models", models]];
  }

  async #open() {
    try {
      const [binary, args] = await this.#invocation();
      if (!this.#lease || this.#lifetime.signal.aborted) return;
      this.#helper = this.#spawn(binary, args);
      this.#write(this.#lease, { type: "start" });
    } catch (error) {
      this.#lease?.sink.send({
        type: "failed",
        reason: error instanceof BuildError ? error.reason : "helper",
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      this.#building = false;
      this.#opening = undefined;
    }
  }

  async #stop() {
    const helper = this.#helper;
    if (!helper) return;
    const { child, closed } = helper;
    if (helper.stopping) return closed;
    helper.stopping = true;
    child.stdin.end();
    const term = setTimeout(() => child.kill("SIGTERM"), 5_000);
    const kill = setTimeout(() => child.kill("SIGKILL"), 10_000);
    try {
      await closed;
    } finally {
      clearTimeout(term);
      clearTimeout(kill);
    }
  }

  #spawn(binary: string, args: string[]): Helper {
    const child = spawn(binary, args, { stdio: ["pipe", "pipe", "pipe"] });
    const decoder = new FrameDecoder();
    let stderr = Buffer.alloc(0);
    let problem: string | undefined;
    const closed = new Promise<void>((resolve) => {
      child.once("close", (code, signal) => {
        this.#helper = undefined;
        resolve();
        if (helper.stopping) this.#start();
        else
          this.#lease?.sink.send({
            type: "failed",
            reason: "helper",
            message:
              problem ??
              (stderr.toString().trim() ||
                `Voice helper exited (${signal ?? code}).`),
          });
      });
    });
    child.on("error", (error) => {
      problem ??= error.message;
    });
    child.stdin.on("error", () => {
      /* The process close reports the failure. */
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = Buffer.concat([stderr, chunk]).subarray(-4096);
    });
    child.stdout.on("data", (chunk: Buffer) => {
      if (problem) return;
      try {
        for (const { session, kind, payload } of decoder.push(chunk)) {
          const lease = this.#lease;
          if (lease?.tag !== session) continue;
          if (kind === 1) {
            if (speechAudioOffset(payload) === undefined)
              throw new Error("Invalid voice helper audio");
            lease.sink.audio(payload);
          } else {
            const frame: unknown = JSON.parse(payload.toString("utf8"));
            if (!output.check(frame))
              throw new Error("Invalid voice helper output");
            lease.sink.send(frame);
          }
        }
      } catch (error) {
        problem = error instanceof Error ? error.message : String(error);
        child.kill("SIGKILL");
      }
    });
    const helper = { child, closed, stopping: false };
    return helper;
  }
}
