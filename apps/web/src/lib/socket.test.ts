import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSocketClient } from "./socket";
import { ConversationTranscript } from "./conversation-transcript";

class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  private messageListeners: (() => void)[] = [];
  constructor(readonly url: URL) {
    FakeSocket.instances.push(this);
  }
  addEventListener(_event: string, listener: () => void) {
    this.messageListeners.push(listener);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  send(value: string) {
    this.sent.push(value);
  }
  receive(value: unknown) {
    for (const listener of this.messageListeners) listener();
    this.onmessage?.({ data: JSON.stringify(value) });
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}
function lastSocket() {
  const socket = FakeSocket.instances.at(-1);
  if (!socket) throw new Error("No socket");
  return socket;
}
beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", new URL("https://pc.tail123.ts.net/c/1"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("shared lazy socket", () => {
  it("opens one same-origin secure socket and stops after the last subscriber", () => {
    const client = createSocketClient();
    expect(FakeSocket.instances).toHaveLength(0);
    const one = client.subscribe(
      { kind: "conversations" },
      { message: vi.fn() },
    );
    const two = client.subscribe(
      { kind: "conversation", conversationId: "42" },
      { message: vi.fn() },
    );
    expect(FakeSocket.instances).toHaveLength(1);
    const socket = lastSocket();
    expect(socket.url.href).toBe("wss://pc.tail123.ts.net/api/socket");
    socket.open();
    expect(socket.sent.map((s) => JSON.parse(s).t)).toEqual(["sub", "sub"]);
    one();
    expect(socket.readyState).toBe(1);
    two();
    expect(socket.readyState).toBe(3);
    expect(client.getSnapshot()).toEqual({ kind: "idle" });
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
  });
  it("backs off to 10 seconds and cancels retries on unsubscribe", () => {
    const client = createSocketClient();
    const stop = client.subscribe(
      { kind: "conversations" },
      { message: vi.fn() },
    );
    for (const delay of [500, 1000, 2000, 4000, 8000, 10_000, 10_000]) {
      lastSocket().close();
      expect(client.getSnapshot()).toEqual({
        kind: "reconnecting",
        retryAt: Date.now() + delay,
      });
      const count = FakeSocket.instances.length;
      vi.advanceTimersByTime(delay - 1);
      expect(FakeSocket.instances).toHaveLength(count);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.instances).toHaveLength(count + 1);
    }
    lastSocket().close();
    stop();
    const count = FakeSocket.instances.length;
    vi.advanceTimersByTime(20_000);
    expect(FakeSocket.instances).toHaveLength(count);
  });
  it("resubscribes with the transcript's current resume window", () => {
    const client = createSocketClient();
    const transcript = new ConversationTranscript(async () => ({ items: [] }));
    const handler = vi.fn();
    const stop = client.subscribe(
      { kind: "conversation", conversationId: "42" },
      { message: handler, resume: () => transcript.resume },
    );
    lastSocket().open();
    expect(JSON.parse(lastSocket().sent[0] ?? "")).toMatchObject({
      topic: { conversationId: "42" },
    });
    lastSocket().receive({ t: "value", id: "1", value: { entries: [] } });
    expect(handler).toHaveBeenCalledOnce();
    // An empty window can still advance the transcript through before.
    const fixture: Parameters<ConversationTranscript["merge"]>[0] = JSON.parse(
      '{"conversation":{"id":42},"entries":[],"before":199,"docs":{}}',
    );
    transcript.merge(fixture);
    lastSocket().close();
    vi.advanceTimersByTime(500);
    lastSocket().open();
    expect(JSON.parse(lastSocket().sent[0] ?? "")).toMatchObject({
      topic: { from: "200" },
    });
    stop();
  });
  it("pings and reconnects a silent connection", () => {
    const client = createSocketClient();
    const stop = client.subscribe(
      { kind: "conversations" },
      { message: vi.fn() },
    );
    lastSocket().open();
    vi.advanceTimersByTime(25_000);
    expect(JSON.parse(lastSocket().sent.at(-1) ?? "")).toEqual({ t: "ping" });
    lastSocket().receive({ t: "pong" });
    vi.advanceTimersByTime(50_000);
    expect(client.getSnapshot()).toEqual({ kind: "connected" });
    vi.advanceTimersByTime(25_000);
    expect(client.getSnapshot().kind).toBe("reconnecting");
    stop();
  });
  it("reacquires a value after a consumer rejects a patch, and retries internal failures", () => {
    const client = createSocketClient();
    const stop = client.subscribe(
      { kind: "conversations" },
      {
        message: () => {
          throw new Error("bad delta");
        },
      },
    );
    lastSocket().open();
    lastSocket().receive({ t: "ops", id: "1", ops: [] });
    const [unsub, resub] = lastSocket()
      .sent.slice(-2)
      .map((s) => JSON.parse(s));
    expect(unsub).toEqual({ t: "unsub", id: "1" });
    // A fresh ID: the old subscription's "end" must not reach the new one.
    expect(resub).toMatchObject({ t: "sub", id: "2" });
    stop();
    expect(JSON.parse(lastSocket().sent.at(-1) ?? "")).toEqual({
      t: "unsub",
      id: "2",
    });
    const other = createSocketClient();
    const done = other.subscribe(
      { kind: "conversations" },
      { message: vi.fn() },
    );
    lastSocket().open();
    lastSocket().receive({
      t: "error",
      id: "1",
      error: { code: "internal", message: "Storage restarting" },
    });
    expect(other.getSnapshot().kind).toBe("reconnecting");
    done();
  });
});
