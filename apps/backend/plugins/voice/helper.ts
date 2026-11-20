import { Buffer } from "node:buffer";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { join } from "node:path";
import { compile } from "@alex/app/v1";
import { privateDirectory } from "@alex/app/v1/node";
import { BuildError, ensureHelper } from "./build.ts";
import {
  type ClientFrame,
  type ServerFrame,
  helperOutput,
} from "./contract.ts";
import { encode, FrameDecoder } from "./frames.ts";

type Sink = {
  send(frame: ServerFrame): void;
  audio(pcm: Buffer): void;
  close(): void;
};

type Session = {
  sink: Sink;
  phase: "new" | "starting" | "ready" | "failed";
  speakId: string | undefined;
};

type Helper = {
  child: ChildProcessWithoutNullStreams;
  closed: Promise<void>;
  stop: () => Promise<void>;
};

const output = compile(helperOutput);

export class HelperManager {
  #session: Session | undefined;
  #helper: Helper | undefined;
  #stopping: Promise<void> | undefined;
  #build: Promise<string> | undefined;
  #idle: ReturnType<typeof setTimeout> | undefined;
  #closed = false;

  constructor(
    private readonly options: {
      home: string;
      nativeDir: string;
      voiceHelper: string | null;
      voiceIdleMs: number;
    },
  ) {}

  attach(sink: Sink) {
    if (this.#session) {
      const old = this.#session;
      old.sink.send({ type: "taken_over" });
      this.#end(old);
      old.sink.close();
    }
    clearTimeout(this.#idle);
    const session: Session = { sink, phase: "new", speakId: undefined };
    this.#session = session;
    return {
      input: (frame: ClientFrame) => {
        if (!this.#current(session)) return;
        if (frame.type === "start") {
          if (session.phase === "new" || session.phase === "failed")
            void this.#start(session);
        } else if (session.phase === "ready") {
          if (frame.type === "speak") session.speakId = frame.id;
          if (frame.type === "silence") session.speakId = undefined;
          this.#write(frame);
        }
      },
      audio: (pcm: Buffer) => {
        const stdin = this.#helper?.child.stdin;
        if (
          this.#current(session) &&
          session.phase === "ready" &&
          stdin?.writable &&
          !stdin.writableNeedDrain
        )
          stdin.write(encode(1, pcm));
      },
      end: () => this.#end(session),
    };
  }

  async close() {
    this.#closed = true;
    const session = this.#session;
    if (session) {
      this.#end(session);
      session.sink.close();
    }
    clearTimeout(this.#idle);
    await this.#stop();
  }

  #current(session: Session) {
    return !this.#closed && this.#session === session;
  }

  #end(session: Session) {
    if (this.#session !== session) return;
    this.#session = undefined;
    this.#write({ type: "end" });
    this.#idle = setTimeout(() => void this.#stop(), this.options.voiceIdleMs);
    this.#idle.unref();
  }

  #stop() {
    if (!this.#helper) return this.#stopping;
    const helper = this.#helper;
    this.#helper = undefined;
    const stopping = helper.stop().finally(() => {
      if (this.#stopping === stopping) this.#stopping = undefined;
    });
    this.#stopping = stopping;
    return stopping;
  }

  #write(frame: ClientFrame | { type: "end" }) {
    const stdin = this.#helper?.child.stdin;
    if (stdin?.writable)
      stdin.write(encode(0, Buffer.from(JSON.stringify(frame))));
  }

  #failure(
    session: Session,
    reason: "unsupported" | "build" | "helper",
    message: string,
  ) {
    session.phase = "failed";
    session.speakId = undefined;
    session.sink.send({ type: "failed", reason, message });
  }

  async #start(session: Session) {
    const { home, nativeDir, voiceHelper } = this.options;
    session.phase = "starting";
    try {
      await this.#stopping;
      if (!this.#current(session)) return;
      if (!this.#helper) {
        let binary = "/bin/sh";
        let args = ["-c", voiceHelper ?? ""];
        if (!voiceHelper) {
          const building = () =>
            this.#session?.sink.send({ type: "preparing", stage: "build" });
          if (this.#build) building();
          else {
            this.#build = ensureHelper(home, nativeDir, building).finally(
              () => {
                this.#build = undefined;
              },
            );
          }
          binary = await this.#build;
          const directory = join(home, "voice/models");
          await privateDirectory(directory);
          args = ["--models", directory];
        }
        if (!this.#current(session)) return;
        this.#helper = this.#spawn(binary, args, Boolean(voiceHelper));
      }
      this.#write({ type: "start" });
    } catch (error) {
      if (this.#current(session))
        this.#failure(
          session,
          error instanceof BuildError ? error.reason : "helper",
          error instanceof Error ? error.message : String(error),
        );
    }
  }

  #spawn(binary: string, args: string[], group: boolean): Helper {
    const child = spawn(binary, args, {
      stdio: ["pipe", "pipe", "pipe"],
      detached: group,
    });
    const decoder = new FrameDecoder();
    let stderr = Buffer.alloc(0);
    let problem: string | undefined;
    const closed = new Promise<void>((resolve) => {
      child.once("close", (code, signal) => {
        resolve();
        if (this.#helper !== helper) return;
        this.#helper = undefined;
        const session = this.#session;
        if (session)
          this.#failure(
            session,
            "helper",
            problem ??
              (stderr.toString().trim() ||
                `Voice helper exited (${signal ?? code}).`),
          );
      });
    });
    function signal(sig: NodeJS.Signals) {
      try {
        if (group && child.pid) process.kill(-child.pid, sig);
        else child.kill(sig);
      } catch (error) {
        if (
          !(error instanceof Error && "code" in error && error.code === "ESRCH")
        )
          throw error;
      }
    }
    const helper: Helper = {
      child,
      closed,
      async stop() {
        child.stdin.end();
        const term = setTimeout(() => signal("SIGTERM"), 5_000);
        const kill = setTimeout(() => signal("SIGKILL"), 10_000);
        try {
          await closed;
        } finally {
          clearTimeout(term);
          clearTimeout(kill);
        }
      },
    };
    child.on("error", (error) => {
      problem ??= error.message;
    });
    child.stdin.on("error", () => {
      /* The helper's close reports the failure. */
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = Buffer.concat([stderr, chunk]).subarray(
        -Math.min(4096, stderr.length + chunk.length),
      );
    });
    child.stdout.on("data", (chunk: Buffer) => {
      if (this.#helper !== helper || problem) return;
      try {
        for (const frame of decoder.push(chunk)) {
          if (frame.kind === 1) {
            if (frame.payload.length % 2)
              throw new Error("Invalid voice helper audio");
            const session = this.#session;
            if (session?.phase === "ready" && session.speakId !== undefined)
              session.sink.audio(frame.payload);
          } else {
            const value: unknown = JSON.parse(frame.payload.toString("utf8"));
            if (!output.check(value))
              throw new Error("Invalid voice helper output");
            this.#output(value);
          }
        }
      } catch (error) {
        problem = error instanceof Error ? error.message : String(error);
        signal("SIGKILL");
      }
    });
    return helper;
  }

  #output(frame: Exclude<ServerFrame, { type: "taken_over" }>) {
    const session = this.#session;
    if (!session) return;
    switch (frame.type) {
      case "preparing":
        if (frame.stage === "build")
          throw new Error("Invalid voice helper stage");
        if (session.phase !== "starting") return;
        break;
      case "ready":
        if (session.phase !== "starting") return;
        session.phase = "ready";
        break;
      case "failed":
        if (frame.reason !== "download" && frame.reason !== "helper")
          throw new Error("Invalid voice helper failure");
        session.phase = "failed";
        session.speakId = undefined;
        break;
      case "spoken":
        if (session.speakId !== frame.id) return;
        session.speakId = undefined;
        break;
      default:
        if (session.phase !== "ready") return;
    }
    session.sink.send(frame);
  }
}
