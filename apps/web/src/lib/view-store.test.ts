import { describe, expect, it, vi } from "vitest";
import { createViewStore } from "./view-store";
describe("immutable view replica", () => {
  it("applies ordered operations and notifies without mutating old snapshots", () => {
    const store = createViewStore<{ text: string; entries: number[] }>();
    const notify = vi.fn();
    const unsubscribe = store.subscribe(notify);
    const original = { text: "hello", entries: [1] };
    store.apply({ t: "value", id: "1", value: original });
    store.apply({
      t: "ops",
      id: "1",
      ops: [
        ["a", ["text"], " world"],
        ["p", ["entries"], 1, 0, [2]],
      ],
    });
    expect(store.getSnapshot()).toEqual({
      text: "hello world",
      entries: [1, 2],
    });
    expect(original).toEqual({ text: "hello", entries: [1] });
    expect(notify).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
  it("replaces a replica mid-stream", () => {
    const store = createViewStore<{ n: number }>();
    store.apply({ t: "value", id: "1", value: { n: 1 } });
    store.apply({ t: "ops", id: "1", ops: [["s", ["n"], 2]] });
    store.apply({ t: "value", id: "1", value: { n: 9 } });
    expect(store.getSnapshot()).toEqual({ n: 9 });
  });
  it("discards an invalid replica and rethrows so the socket reacquires it", () => {
    const store = createViewStore();
    const notify = vi.fn();
    store.subscribe(notify);
    store.apply({ t: "value", id: "1", value: {} });
    expect(() =>
      store.apply({
        t: "ops",
        id: "1",
        ops: [["s", ["__proto__", "bad"], true]],
      }),
    ).toThrow();
    expect(store.getSnapshot()).toBeUndefined();
    expect(notify).toHaveBeenCalledTimes(2);
    store.apply({ t: "value", id: "1", value: { recovered: true } });
    expect(store.getSnapshot()).toEqual({ recovered: true });
  });
});
