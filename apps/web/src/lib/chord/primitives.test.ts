import { constant } from "@alex/app/v1";
import { Projects } from "@plugins/projects/contract";
import { createRoot, createSignal, flush } from "solid-js";
import { describe, expect, test } from "vitest";
import type { ChordHost } from "./connection";
import { contract, createLive } from "./primitives";

function fakeHost() {
  const holds: { params: unknown; released: boolean }[] = [];
  const host = {
    hold(_type: unknown, params: unknown) {
      const entry = { params, released: false };
      holds.push(entry);
      return {
        state: constant({ kind: "live" }),
        release: () => {
          entry.released = true;
        },
      };
    },
  } as unknown as ChordHost;
  return { host, holds };
}

describe("contract()", () => {
  test("holds while params are defined, and releases on change and cleanup", () => {
    const { host, holds } = fakeHost();
    const [project, setProject] = createSignal<string | undefined>(undefined);
    const dispose = createRoot((dispose) => {
      const held = contract({ host, loaded: () => true }, Projects, () => {
        const id = project();
        return id ? ({ id } as never) : undefined;
      });
      // A memo runs when it's read: the page reads the ref through its members.
      createRoot(() => held.state);
      return dispose;
    });
    flush();
    expect(holds).toEqual([]);

    setProject("alex");
    flush();
    expect(holds).toEqual([{ params: { id: "alex" }, released: false }]);

    setProject("sofi");
    flush();
    expect(holds.map((h) => [h.params, h.released])).toEqual([
      [{ id: "alex" }, true],
      [{ id: "sofi" }, false],
    ]);

    dispose();
    expect(holds.every((h) => h.released)).toBe(true);
  });
});

describe("createLive()", () => {
  test("follows a constant watchable", async () => {
    let read!: () => { a: number } | undefined;
    const dispose = createRoot((dispose) => {
      read = createLive(() => constant({ a: 1 }));
      return dispose;
    });
    flush();
    await Promise.resolve();
    flush();
    expect(read()).toEqual({ a: 1 });
    dispose();
  });

  test("forgets the old value when its source switches to one without a value yet", async () => {
    const loaded = constant({ a: 1 });
    // Bound later: no value, and its watch never starts.
    const delayed = {
      get value(): { a: number } {
        throw new Error("not bound");
      },
      watch: () => new Promise<never>(() => {}),
    } as unknown as typeof loaded;
    const [which, setWhich] = createSignal<"loaded" | "delayed">("loaded");
    let read!: () => { a: number } | undefined;
    const dispose = createRoot((dispose) => {
      read = createLive(() => (which() === "loaded" ? loaded : delayed));
      return dispose;
    });
    flush();
    await Promise.resolve();
    flush();
    expect(read()).toEqual({ a: 1 });
    setWhich("delayed");
    flush();
    expect(read()).toBeUndefined();
    dispose();
  });
});
