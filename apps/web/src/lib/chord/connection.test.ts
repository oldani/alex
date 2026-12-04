import { describe, expect, test } from "vitest";
import {
  initialMachine,
  RETRY_INITIAL_MS,
  RETRY_MAX_MS,
  STABLE_MS,
  step,
  type ConnectionEvent,
  type Machine,
} from "./connection";

const run = (events: ConnectionEvent[], from: Machine = initialMachine) =>
  events.reduce(
    (state, event) => {
      const next = step(state.machine, event);
      return {
        machine: next.machine,
        effects: [...state.effects, next.effect],
      };
    },
    { machine: from, effects: [] as unknown[] },
  );

describe("the connection machine", () => {
  test("backs off from 250ms to 5s, and a stable connection starts over", () => {
    const delays: number[] = [];
    let machine = initialMachine;
    let at = 0;
    for (let i = 0; i < 7; i++) {
      const closed = step(machine, { type: "closed", at });
      machine = closed.machine;
      if (closed.effect?.kind === "wait") delays.push(closed.effect.until - at);
      machine = step(machine, { type: "retry", at }).machine;
    }
    expect(delays).toEqual([250, 500, 1000, 2000, 4000, 5000, 5000]);
    expect(delays[0]).toBe(RETRY_INITIAL_MS);
    expect(Math.max(...delays)).toBe(RETRY_MAX_MS);

    at = 1000;
    machine = step(machine, { type: "opened", at }).machine;
    expect(machine.connection).toEqual({ kind: "connected" });
    const after = step(machine, { type: "closed", at: at + STABLE_MS });
    expect(after.machine.connection).toEqual({
      kind: "reconnecting",
      retryAt: at + STABLE_MS + RETRY_INITIAL_MS,
    });
  });

  test("a wake retries at once while reconnecting, and checks a connected socket for silence", () => {
    const { machine, effects } = run([
      { type: "opened", at: 0 },
      { type: "wake", at: 1 },
      { type: "closed", at: 2 },
      { type: "wake", at: 3 },
    ]);
    expect(effects).toEqual([
      undefined,
      { kind: "check-stale" },
      { kind: "wait", until: 2 + RETRY_INITIAL_MS },
      { kind: "connect" },
    ]);
    expect(machine.connection).toEqual({ kind: "connecting" });
  });

  test("a 401 signs the device out for good", () => {
    const { machine, effects } = run([
      { type: "closed", at: 0 },
      { type: "unauthorized" },
      { type: "retry", at: 300 },
      { type: "opened", at: 400 },
    ]);
    expect(machine.connection).toEqual({ kind: "signed-out" });
    expect(effects.slice(1)).toEqual([undefined, undefined, undefined]);
  });
});
