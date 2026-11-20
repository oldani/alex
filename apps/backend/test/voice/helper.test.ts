import assert from "node:assert/strict";
import test from "node:test";
import { BuildError } from "#plugins/voice/build.ts";
import type { ServerFrame } from "#plugins/voice/contract.ts";
import { HelperManager } from "#plugins/voice/helper.ts";

function sink() {
  const frames: ServerFrame[] = [];
  let closed = false;
  return {
    frames,
    get closed() {
      return closed;
    },
    send: (frame: ServerFrame) => {
      frames.push(frame);
    },
    audio: () => {},
    close: () => {
      closed = true;
    },
  };
}

test("takeover during a voice build replays build status and shares the same attempt", async (t) => {
  let announceBuild = () => {};
  const started = new Promise<void>((resolve) => {
    announceBuild = resolve;
  });
  let rejectBuild: (error: Error) => void = () => {};
  const build = new Promise<string>((_resolve, reject) => {
    rejectBuild = reject;
  });
  const failure = new BuildError("build", "Swift build failed");
  let attempts = 0;
  const manager = new HelperManager(
    { home: ".", nativeDir: ".", command: null, idleMs: 300_000 },
    async (_home, _nativeDir, onBuild) => {
      if (++attempts === 1) {
        onBuild();
        announceBuild();
        return build;
      }
      throw failure; // A new attempt fails its preflight, without starting a build.
    },
  );
  t.after(async () => {
    rejectBuild(failure);
    await manager.close();
  });

  const first = sink();
  manager.attach(first);
  await started;
  const building = { type: "preparing", stage: "build" };
  assert.deepEqual(first.frames, [building]);

  const second = sink();
  const session = manager.attach(second);
  assert.deepEqual(first.frames, [building, { type: "taken_over" }]);
  assert.equal(first.closed, true);
  assert.deepEqual(second.frames, [building]);

  session.end();
  const reconnected = sink();
  manager.attach(reconnected);
  assert.deepEqual(reconnected.frames, [building]);
  assert.equal(attempts, 1);

  rejectBuild(failure);
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
  assert.deepEqual(reconnected.frames, [
    building,
    { type: "failed", reason: "build", message: failure.message },
  ]);
  const retry = sink();
  manager.attach(retry);
  assert.deepEqual(retry.frames, []);
  assert.equal(attempts, 2);
});
