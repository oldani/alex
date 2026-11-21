import { afterEach, expect, it, vi } from "vitest";
import type { ServerFrame } from "@plugins/voice/contract";
import { HandsFreeSession, type VoiceIO } from "./session";

afterEach(() => vi.useRealTimers());

function deferred<T>() {
  let resolve = (_value: T) => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fixture(ready = Promise.resolve()) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const send = vi.fn(async () => true);
  const stop = vi.fn();
  const takenOver = vi.fn();
  const audioClosed = vi.fn();
  const socket = { send: vi.fn(), audio: vi.fn(), stop: vi.fn() };
  const player = {
    play: vi.fn(),
    push: vi.fn(),
    finish: vi.fn(),
    stop: vi.fn(),
    tone: vi.fn(),
  };
  const wake = deferred<{ release: () => Promise<void> }>();
  const nextId = vi.fn(() => "speech");
  let mic: Parameters<VoiceIO["audio"]>[0] | undefined;
  let capture: AbortSignal | undefined;
  let peer: Parameters<VoiceIO["socket"]>[0] | undefined;
  const io: VoiceIO = {
    audio(events, signal) {
      mic = events;
      capture = signal;
      return { ready, player, close: audioClosed };
    },
    socket(events) {
      peer = events;
      return socket;
    },
    wakeLock: () => wake.promise,
    nextId,
  };
  const session = new HandsFreeSession("push", false, undefined, takenOver, io);
  session.setActions({ send, stop, blocked: false });
  function frame(value: ServerFrame) {
    peer?.frame(value);
  }
  function utterance(text: string) {
    frame({ type: "speech_start" });
    frame({ type: "speech_end" });
    frame({ type: "transcript", text });
  }
  return {
    session,
    send,
    stop,
    socket,
    player,
    audioClosed,
    wake,
    takenOver,
    nextId,
    frame,
    utterance,
    capture: () => capture,
    mic: () => mic,
    connected: () => Boolean(peer),
  };
}

it("sends a pending utterance once, steers, handles a run ending, and plays its reply", async () => {
  const f = fixture();
  const listener = vi.fn();
  const unsubscribe = f.session.subscribe(listener);
  await f.session.start();
  const pcm = new ArrayBuffer(2);
  f.mic()?.frame(pcm);
  expect(f.socket.audio).not.toHaveBeenCalled();
  f.frame({ type: "ready" });
  f.mic()?.frame(pcm);
  expect(f.socket.audio).toHaveBeenLastCalledWith(new ArrayBuffer(2));
  expect(f.socket.audio.mock.lastCall?.[0]).not.toBe(pcm);
  f.session.dispatch({ type: "talk", on: true });
  f.mic()?.frame(pcm);
  f.mic()?.level(0.1);
  expect(f.socket.audio).toHaveBeenLastCalledWith(pcm);
  expect(f.session.getSnapshot().level).toBe(0.1);
  f.utterance("first");
  await vi.advanceTimersByTimeAsync(500);
  f.utterance("part");
  await vi.advanceTimersByTimeAsync(1499);
  expect(f.send).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(f.send).toHaveBeenCalledExactlyOnceWith("first part", "steer");
  expect(f.player.tone).toHaveBeenCalledWith("sent");
  expect(f.nextId).not.toHaveBeenCalled();

  f.session.dispatch({
    type: "run",
    running: true,
    failed: false,
    answer: { key: "before", text: "Earlier reply." },
  });
  f.session.dispatch({
    type: "run",
    running: false,
    failed: false,
    answer: { key: "new", text: "All done." },
  });
  expect(f.player.play).toHaveBeenCalledWith("speech");
  expect(f.socket.send).toHaveBeenCalledWith({
    type: "speak",
    id: "speech",
    text: "All done.",
  });
  f.frame({ type: "spoken", id: "speech" });
  expect(f.player.finish).toHaveBeenCalledWith("speech");
  f.mic()?.played();
  expect(f.session.getSnapshot().state.phase.kind).toBe("listening");
  expect(listener).toHaveBeenCalled();
  unsubscribe();
  listener.mockClear();
  f.mic()?.level(0.5);
  expect(listener).not.toHaveBeenCalled();
  f.session.dispose();
});

it("uses the current actions at the deadline and recovers after empty speech", async () => {
  const f = fixture();
  await f.session.start();
  f.frame({ type: "ready" });
  f.utterance("keep my text");
  f.session.setActions({ send: f.send, stop: f.stop, blocked: true });
  await vi.advanceTimersByTimeAsync(1500);
  expect(f.send).not.toHaveBeenCalled();
  expect(f.session.getSnapshot().state.unsent).toBe("keep my text");
  f.mic()?.played();
  f.frame({ type: "speech_start" });
  f.frame({ type: "speech_end" });
  await vi.advanceTimersByTimeAsync(3999);
  expect(f.session.getSnapshot().state.phase.kind).toBe("hearing");
  await vi.advanceTimersByTimeAsync(1);
  expect(f.session.getSnapshot().state.phase.kind).toBe("listening");
  f.session.dispose();
});

it("cancels pending work and releases resources on takeover", async () => {
  const f = fixture();
  await f.session.start();
  const release = vi.fn(async () => {});
  f.wake.resolve({ release });
  await Promise.resolve();
  f.frame({ type: "ready" });
  f.utterance("do not send");
  f.frame({ type: "taken_over" });
  f.session.dispose();
  await vi.advanceTimersByTimeAsync(4000);
  expect(f.takenOver).toHaveBeenCalledOnce();
  expect(f.capture()?.aborted).toBe(true);
  expect(f.socket.stop).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledOnce();
  expect(f.audioClosed).toHaveBeenCalledOnce();
  expect(f.send).not.toHaveBeenCalled();
});

it("does not open a socket or retain a wake lock when disabled during capture startup", async () => {
  const capture = deferred<void>();
  const f = fixture(capture.promise);
  const starting = f.session.start();
  f.session.dispose();
  const release = vi.fn(async () => {});
  capture.resolve(undefined);
  f.wake.resolve({ release });
  await starting;
  expect(release).toHaveBeenCalledOnce();
  expect(f.connected()).toBe(false);
  expect(f.capture()?.aborted).toBe(true);
  expect(f.audioClosed).toHaveBeenCalledOnce();
});

it("ends capture on failure without hiding the reason", async () => {
  const f = fixture();
  await f.session.start();
  f.frame({ type: "failed", reason: "helper", message: "Helper stopped." });
  expect(f.session.getSnapshot()).toMatchObject({
    state: { phase: { kind: "failed", message: "Helper stopped." } },
    level: 0,
  });
  expect(f.audioClosed).toHaveBeenCalledOnce();
});
