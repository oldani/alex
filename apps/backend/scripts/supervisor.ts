// Runs the Alex server and restarts it when the server asks. Adapted from pi/apps/p2/scripts/dev.mjs (MIT).
// Plain `node` runs this file: it uses only erasable TypeScript and imports only `node:` modules, so it never needs a
// reload itself. Usage: node scripts/supervisor.ts <entry>
import { type ChildProcess, fork } from "node:child_process";

type Message = { type: "ready" } | { type: "restart"; resume: string[] };

const KILL_AFTER_MS = 10_000;
const entry = process.argv[2];
if (!entry) {
  process.stderr.write("Usage: node scripts/supervisor.ts <entry>\n");
  process.exit(2);
}

/** A child's message, or `undefined` for anything this supervisor doesn't know. */
function parse(value: unknown): Message | undefined {
  if (!value || typeof value !== "object") return undefined;
  const message = value as { type?: unknown; resume?: unknown };
  if (message.type === "ready") return { type: "ready" };
  if (
    message.type === "restart" &&
    Array.isArray(message.resume) &&
    message.resume.every((id) => typeof id === "string")
  )
    return { type: "restart", resume: message.resume };
  return undefined;
}

let child: ChildProcess | undefined;
let ready = false;
let started = 0;
let restarting = false;
let closing = false;

function start(resume: readonly string[]) {
  started++;
  ready = false;
  // Set here only: a supervisor started from inside Alex inherits Alex's own values.
  const { ALEX_RESTARTED: _restarted, ...inherited } = process.env;
  const current = fork(entry as string, [], {
    stdio: "inherit",
    execArgv: ["--env-file-if-exists=.env", "--import", "tsx"],
    env: {
      ...inherited,
      ALEX_SUPERVISED: "1",
      ALEX_RESUME: JSON.stringify(resume),
      ...(started > 1 ? { ALEX_RESTARTED: "1" } : {}),
    },
  });
  child = current;
  current.on("message", (value) => {
    const message = parse(value);
    if (!message || child !== current) return;
    if (message.type === "ready") {
      ready = true;
      if (started > 1) process.stdout.write("Alex: restarted\n");
    } else if (!closing && !restarting) void restart(current, message.resume);
  });
  current.on("exit", (code) => {
    if (child !== current || restarting) return;
    child = undefined;
    if (closing) process.exit(code ?? 0);
    if (!ready) {
      process.stderr.write(
        "Alex failed to start. Fix the error above, then run npm start again.\n",
      );
      process.exit(1);
    }
    // A crash after start isn't restarted.
    process.exit(code ?? 1);
  });
}

/** Resolves once `current` exited, sending `SIGKILL` after `KILL_AFTER_MS`. */
function exited(current: ChildProcess) {
  return new Promise<void>((resolve) => {
    if (current.exitCode !== null || current.signalCode !== null)
      return resolve();
    const force = setTimeout(() => current.kill("SIGKILL"), KILL_AFTER_MS);
    current.once("exit", () => {
      clearTimeout(force);
      resolve();
    });
  });
}

async function restart(current: ChildProcess, resume: readonly string[]) {
  restarting = true;
  const done = exited(current);
  current.kill("SIGTERM");
  await done;
  restarting = false;
  if (closing) process.exit(0);
  start(resume);
}

function close(signal: NodeJS.Signals) {
  if (closing) return;
  closing = true;
  const current = child;
  if (!current) {
    if (!restarting) process.exit(0);
    return;
  }
  // Ctrl-C reaches the child too, since both share a process group; a second signal would be one too many.
  if (signal === "SIGTERM") current.kill("SIGTERM");
  else setTimeout(() => current.kill("SIGTERM"), 1000).unref();
  void exited(current);
}

process.on("SIGINT", () => close("SIGINT"));
process.on("SIGTERM", () => close("SIGTERM"));
start([]);
