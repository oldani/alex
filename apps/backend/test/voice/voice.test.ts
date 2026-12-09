import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { MAX_AUDIO_FRAME, readSpeechAudio } from "#plugins/voice/contract.ts";
import { createServer } from "#src/server.ts";
import { ctx, temporaryHome } from "#support/chord.ts";

async function fixture(
  t: TestContext,
  options: { crash?: boolean; idle?: number } = {},
) {
  const temp = await temporaryHome();
  const pidFile = join(temp.home, "pid");
  const script = fileURLToPath(
    new URL("../support/fake-voice-helper.ts", import.meta.url),
  );
  const server = await createServer(
    {
      home: temp.home,
      host: "127.0.0.1",
      port: 0,
      allowedHosts: [],
      webDist: temp.home,
      voiceHelper: `env FAKE_VOICE_PID="${pidFile}" FAKE_VOICE_CRASH=${options.crash ? 1 : 0} node --import tsx "${script}"`,
    },
    {
      listen: true,
      fetchModelCatalogs: false,
      voiceIdleMs: options.idle ?? 300_000,
    },
  );

  const sockets = new Set<WebSocket>();
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await server.close();
    await temp.close();
  });
  const { port } = await server.http.listening(ctx);
  const origin = `http://127.0.0.1:${port}`;
  const url = `ws://127.0.0.1:${port}/voice`;
  const { token } = server.access.issueToken();
  const response = await fetch(`${origin}/owner`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  assert.equal(response.status, 303);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const closedSignal = AbortSignal.timeout(4000);

  return {
    url,
    origin,
    pidFile,
    async connect() {
      const socket = new WebSocket(url, {
        headers: { Cookie: cookie, Origin: origin },
      });
      sockets.add(socket);
      const frames: unknown[] = [];
      socket.on("message", (data, binary) => {
        frames.push(binary ? data : JSON.parse(data.toString()));
      });
      const closed = once(socket, "close");
      void closed.catch(() => {});
      await once(socket, "open", { signal: closedSignal });
      return {
        socket,
        closed,
        send(frame: object) {
          socket.send(JSON.stringify(frame));
        },
        async next() {
          while (!frames.length)
            await setTimeout(10, undefined, { signal: closedSignal });
          return frames.shift();
        },
      };
    },
  };
}

type Connection = Awaited<
  ReturnType<Awaited<ReturnType<typeof fixture>>["connect"]>
>;
async function start(connection: Connection) {
  connection.send({ type: "start" });
  assert.deepEqual(await connection.next(), {
    type: "preparing",
    stage: "download",
    progress: 0.5,
  });
  assert.deepEqual(await connection.next(), { type: "ready" });
}

test("voice upgrades require an owner cookie", async (t) => {
  const { url, origin } = await fixture(t);
  const socket = new WebSocket(url, { headers: { Origin: origin } });
  socket.on("error", () => {});
  t.after(() => {
    socket.terminate();
  });
  const status = await new Promise((resolve) => {
    socket.once("unexpected-response", (_request, response) => {
      response.resume();
      resolve(response.statusCode);
    });
  });
  assert.equal(status, 401);
});

test("voice relays recognition and synthesis frames", async (t) => {
  const { connect } = await fixture(t);
  const client = await connect();
  await start(client);
  client.socket.send(Buffer.from([1, 0]));
  assert.deepEqual(await client.next(), { type: "speech_start" });
  assert.deepEqual(await client.next(), { type: "partial", text: "utter" });
  client.socket.send(Buffer.alloc(25_600));
  assert.deepEqual(await client.next(), { type: "speech_end" });
  assert.deepEqual(await client.next(), {
    type: "transcript",
    text: "utterance 1",
  });
  client.send({ type: "speak", id: "first", text: "Hello" });
  for (let i = 0; i < 2; i++) {
    const payload = await client.next();
    assert.ok(Buffer.isBuffer(payload));
    const speech = readSpeechAudio(payload);
    assert.equal(speech?.id, "first");
    assert.deepEqual(speech.pcm, Buffer.alloc(3840));
  }
  assert.deepEqual(await client.next(), { type: "spoken", id: "first" });
});

test("voice rejects malformed text and audio before start", async (t) => {
  const { connect } = await fixture(t);
  for (const frame of ["{", '{"type":"speak","id":""}', Buffer.alloc(2)]) {
    const client = await connect();
    client.socket.send(frame);
    assert.equal((await client.closed)[0], 1008);
  }
  const client = await connect();
  client.socket.send(Buffer.alloc(MAX_AUDIO_FRAME + 2));
  assert.equal((await client.closed)[0], 1009); // ws rejects oversize frames before dispatch.
});

test("takeover reuses the helper but drops the previous lease’s text and audio", async (t) => {
  const { connect, pidFile } = await fixture(t);
  const a = await connect();
  await start(a);
  const before = await readFile(pidFile, "utf8");
  const b = await connect();
  assert.equal(a.socket.readyState, WebSocket.OPEN);
  await start(b);
  assert.deepEqual(await a.next(), { type: "taken_over" });
  assert.equal((await a.closed)[0], 1000);
  assert.equal(await readFile(pidFile, "utf8"), before);
});

test("a crashed helper reports its stderr and the next start spawns a fresh process", async (t) => {
  const { connect, pidFile } = await fixture(t, { crash: true });
  const a = await connect();
  await start(a);
  const before = await readFile(pidFile, "utf8");
  a.socket.send(Buffer.from([1, 0]));
  assert.deepEqual(await a.next(), {
    type: "failed",
    reason: "helper",
    message: "boom",
  });
  const b = await connect();
  await start(b);
  assert.notEqual(await readFile(pidFile, "utf8"), before);
});

test("the helper exits after the last voice socket has idled", async (t) => {
  const { connect, pidFile } = await fixture(t, { idle: 100 });
  const client = await connect();
  await start(client);
  const pid = Number(await readFile(pidFile, "utf8"));
  process.kill(pid, 0);
  client.socket.close();
  await client.closed;
  const signal = AbortSignal.timeout(4_000);
  while (true) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      assert.match(String(error), /ESRCH/);
      break;
    }
    await setTimeout(10, undefined, { signal });
  }
});
