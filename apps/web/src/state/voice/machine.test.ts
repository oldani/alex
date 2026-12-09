import type { ServerFrame } from "@plugins/voice/contract";
import { expect, it } from "vitest";
import { type Event, initialState, type State, step } from "./machine";

function run(state: State, events: Event[]) {
  const effects = [];
  for (const event of events) {
    // Ticks come after the pending delay.
    const now = event.type === "tick" ? 10_000 : 0;
    const next = step(state, event, now, () => "speech");
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects };
}
const server = (frame: ServerFrame): Event => ({ type: "server", frame });
const ready = run(initialState("wake", false), [
  server({ type: "ready" }),
]).state;

it("takes Spanish turns addressed to Alex and Spanish commands", () => {
  const { effects } = run(ready, [
    server({ type: "speech_start" }),
    server({ type: "speech_end" }),
    server({ type: "transcript", text: "¡Oye Álex! Corre las pruebas." }),
    { type: "tick" },
  ]);
  expect(effects).toContainEqual({ type: "send", text: "Corre las pruebas." });

  const stopped = run({ ...ready, running: true, phase: { kind: "working" } }, [
    server({ type: "speech_start" }),
    server({ type: "speech_end" }),
    server({ type: "transcript", text: "Álex, para." }),
  ]);
  expect(stopped.effects).toContainEqual({ type: "stop_run" });
});

it("stops speaking as soon as a caption carries the name, and sends the turn without it", () => {
  const { state, effects } = run(
    { ...ready, phase: { kind: "speaking", id: "a", text: "Done." } },
    [
      server({ type: "speech_start" }),
      server({ type: "partial", text: "Something else" }),
      server({ type: "partial", text: "Alex, wait" }),
    ],
  );
  expect(effects).toEqual([{ type: "silence" }]);
  expect(state.phase).toMatchObject({ kind: "hearing", partial: "wait" });

  const sent = run(state, [
    server({ type: "speech_end" }),
    server({ type: "transcript", text: "Alex, wait a second." }),
    { type: "tick" },
  ]);
  expect(sent.effects).toContainEqual({ type: "send", text: "wait a second." });
});
