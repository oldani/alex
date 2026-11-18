// A stand-in server for `scripts/supervisor.ts`. It appends what it was started with to `FIXTURE_OUT`, one JSON line
// per start. `FIXTURE_MODE=fail` exits before it is ready. Otherwise the first start asks for a restart, and a
// restarted one exits by itself.
import { appendFileSync } from "node:fs";

const out = process.env.FIXTURE_OUT;
if (!out) throw new Error("FIXTURE_OUT is required");
appendFileSync(
  out,
  `${JSON.stringify({
    resume: process.env.ALEX_RESUME,
    restarted: process.env.ALEX_RESTARTED ?? null,
    supervised: process.env.ALEX_SUPERVISED,
  })}\n`,
);
if (process.env.FIXTURE_MODE === "fail") process.exit(3);
process.send?.({ type: "ready" });
if (process.env.ALEX_RESTARTED === "1") process.exit(0);
// Unknown messages are ignored.
process.send?.({ type: "restart", resume: "not a list" });
process.send?.({ type: "restart", resume: ["a", "b"] });
const alive = setInterval(() => {}, 1000);
process.once("SIGTERM", () => {
  clearInterval(alive);
  process.exit(0);
});
