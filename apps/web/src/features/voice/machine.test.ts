import type { ServerFrame } from "@plugins/voice/contract";
import { expect, it } from "vitest";
import { type Event, initialState, type Mode, step } from "./machine";

function voice(running = false, mode: Mode = "push") {
  let state = initialState(mode, running);
  function fire(event: Event, now = 0, id = "speech-1") {
    const next = step(state, event, now, () => id);
    state = next.state;
    return next;
  }
  const server = (frame: ServerFrame, now = 0) =>
    fire({ type: "server", frame }, now);
  function utterance(text: string, now = 0) {
    server({ type: "speech_start" });
    server({ type: "speech_end" });
    return server({ type: "transcript", text }, now);
  }
  server({ type: "ready" });
  return { fire, server, utterance };
}

it("sends and plays the sent tone at the deadline, once", () => {
  const { fire, utterance } = voice();
  expect(utterance("test it", 100).state.phase).toEqual({
    kind: "pending",
    text: "test it",
    deadline: 1600,
  });
  expect(fire({ type: "tick" }, 1599).effects).toEqual([]);
  expect(fire({ type: "tick" }, 1600).effects).toEqual([
    { type: "send", text: "test it" },
    { type: "tone", tone: "sent" },
  ]);
  expect(fire({ type: "tick" }, 1700).effects).toEqual([]);
});

it("starts a fresh countdown and appends after a pause", () => {
  const { fire, server, utterance } = voice();
  utterance("rename the hook");
  server({ type: "speech_start" }, 900);
  expect(fire({ type: "tick" }, 1500).effects).toEqual([]);
  server({ type: "speech_end" }, 2200);
  server({ type: "transcript", text: "in composer" }, 2400);
  expect(fire({ type: "tick" }, 3900).effects[0]).toEqual({
    type: "send",
    text: "rename the hook in composer",
  });
});

it("does not send if the next phrase starts while ASR is finishing the first", () => {
  const { fire, server } = voice();
  server({ type: "speech_start" });
  server({ type: "speech_end" });
  server({ type: "speech_start" });
  expect(
    server({ type: "transcript", text: "rename the hook" }).state.phase.kind,
  ).toBe("hearing");
  expect(fire({ type: "tick" }, 1800).effects).toEqual([]);
  server({ type: "speech_end" });
  expect(
    server({ type: "transcript", text: "in composer" }).state.phase,
  ).toMatchObject({
    kind: "pending",
    text: "rename the hook in composer",
  });
});

it("handles an empty recognition without getting stuck in hearing", () => {
  const { fire, server } = voice();
  server({ type: "speech_start" });
  server({ type: "speech_end" });
  expect(fire({ type: "no_transcript" }).state.phase.kind).toBe("listening");
});

it("treats punctuation and case as insignificant for single-word commands", () => {
  const { fire, utterance } = voice();
  utterance("rename that");
  expect(utterance("  ‘CANCEL.’ ").state.phase.kind).toBe("listening");
  expect(fire({ type: "tick" }, 1800).effects).toEqual([]);
  expect(utterance("cancel the operation").state.phase.kind).toBe("pending");
});

it("voice stop drops pending words and suppresses the default answer", () => {
  const { fire, utterance } = voice(true);
  utterance("rename that");
  const result = utterance("stop");
  expect(result.effects).toEqual([{ type: "stop_run" }]);
  expect(result.state.stoppedByVoice).toBe(true);
  expect(fire({ type: "run", running: false, failed: false }).effects).toEqual([
    { type: "tone", tone: "done" },
  ]);
  expect(
    fire({ type: "run", running: true, failed: false }).state.stoppedByVoice,
  ).toBe(false);
});

it("speaks the outcome, interrupts on speech, and can repeat it with a fresh ID", () => {
  const { fire, server, utterance } = voice(true);
  expect(
    fire({
      type: "run",
      running: false,
      failed: false,
      answer: { key: "new", text: "**Tests pass.**" },
    }).effects,
  ).toEqual([
    { type: "tone", tone: "done" },
    { type: "speak", id: "speech-1", text: "Tests pass." },
  ]);
  expect(server({ type: "speech_start" }).effects).toEqual([
    { type: "silence" },
  ]);
  server({ type: "speech_end" });
  expect(
    fire(
      { type: "server", frame: { type: "transcript", text: "Repeat!" } },
      0,
      "speech-2",
    ).effects,
  ).toEqual([{ type: "speak", id: "speech-2", text: "Tests pass." }]);
  expect(fire({ type: "played" }).state.phase.kind).toBe("listening");
  expect(utterance("stop").effects).toEqual([{ type: "stop_run" }]);
});

it("does not speak an outcome over a pending message", () => {
  const { fire, utterance } = voice(true);
  utterance("now rename it");
  const result = fire({
    type: "run",
    running: false,
    failed: false,
    answer: { key: "new", text: "Finished." },
  });
  expect(result.state.phase.kind).toBe("pending");
  expect(result.effects).toEqual([{ type: "tone", tone: "done" }]);
});

it("keeps blocked text and only speaks the failure explanation", () => {
  const { fire, utterance } = voice();
  utterance("try this");
  const result = fire({ type: "tick", blocked: true }, 1500);
  expect(result.effects).toEqual([
    { type: "speak", id: "speech-1", text: "I can't send right now." },
  ]);
  expect(result.state.unsent).toBe("try this");
  fire({ type: "played" });
  expect(fire({ type: "cancel" }).state.unsent).toBe("");
});

it("compares the answer key at the run boundary and distinguishes failure from an empty run", () => {
  const { fire } = voice();
  const last = { answer: { key: "old", text: "Old reply." } };
  fire({ type: "run", running: true, failed: false, ...last });
  expect(
    fire({ type: "run", running: false, failed: true, ...last }).effects.at(-1),
  ).toMatchObject({ type: "speak", text: "The run failed." });
  fire({ type: "played" });
  fire({ type: "run", running: true, failed: false, ...last });
  expect(
    fire({ type: "run", running: false, failed: false, ...last }).effects.at(
      -1,
    ),
  ).toMatchObject({ type: "speak", text: "Done. Check the screen." });
});

it("only allocates a speech id when it speaks", () => {
  const state = initialState("wake", false);
  expect(() =>
    step(state, { type: "server", frame: { type: "ready" } }, 0, () => {
      throw new Error("no speech");
    }),
  ).not.toThrow();
});

it("in wake mode, acts only on turns addressed to Alex and keeps speaking over other voices", () => {
  const { fire, server, utterance } = voice(true, "wake");
  expect(utterance("can you pass the salt").state.phase.kind).toBe("working");
  expect(utterance("Hey Alex, rename the hook.").state.phase).toMatchObject({
    kind: "pending",
    text: "rename the hook.",
  });
  fire({ type: "tick" }, 1500);
  utterance("Alex.");
  expect(utterance("add a test").state.phase).toMatchObject({
    kind: "pending",
    text: "add a test",
  });
  fire({ type: "cancel" });
  fire({
    type: "run",
    running: false,
    failed: false,
    answer: { key: "new", text: "Renamed it." },
  });
  expect(server({ type: "speech_start" }).effects).toEqual([]);
  expect(utterance("Alexandra, stop").state.phase.kind).toBe("speaking");
  expect(utterance("alex stop").effects).toEqual([
    { type: "silence" },
    { type: "stop_run" },
  ]);
});

it("in wake mode, a tap on Talk skips the wake word for one turn", () => {
  const { fire, utterance } = voice(false, "wake");
  fire({ type: "talk", on: true });
  expect(utterance("rename the hook").state).toMatchObject({
    talking: false,
    phase: { kind: "pending", text: "rename the hook" },
  });
  fire({ type: "cancel" });
  expect(utterance("rename the hook").state.phase.kind).toBe("listening");
});

it("in push mode, pressing Talk interrupts the answer", () => {
  const { fire } = voice(true);
  fire({ type: "run", running: false, failed: false });
  const result = fire({ type: "talk", on: true });
  expect(result.effects).toEqual([{ type: "silence" }]);
  expect(result.state).toMatchObject({
    talking: true,
    phase: { kind: "listening" },
  });
});
