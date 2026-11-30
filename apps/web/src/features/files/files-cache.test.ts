import { expect, it } from "vitest";
import { FilesCache, type Query } from "./files-cache";

/** A query whose answers the test settles by hand, in any order. */
function manual(key: string, revision: number) {
  const calls: { resolve: (v: string) => void; reject: (e: Error) => void }[] =
    [];
  const query: Query<string> = {
    key,
    revision,
    request: () =>
      new Promise<string>((resolve, reject) => calls.push({ resolve, reject })),
  };
  return { query, calls };
}
const settle = () => new Promise((r) => setTimeout(r));

it("loads each revision once and keeps the old value while the next loads", async () => {
  const cache = new FilesCache();
  const first = manual("a", 1);
  cache.load(first.query);
  cache.load(first.query);
  expect(first.calls).toHaveLength(1);
  first.calls[0]?.resolve("one");
  await settle();
  cache.load(first.query);
  expect(first.calls).toHaveLength(1);
  // A prefetch answered at revision 1 is not fresh for revision 2.
  const second = manual("a", 2);
  cache.load(second.query);
  expect(second.calls).toHaveLength(1);
  expect(cache.get("a")).toEqual({ value: "one" });
  second.calls[0]?.resolve("two");
  await settle();
  expect(cache.get("a")).toEqual({ value: "two" });
});

it("keeps the shown answer, unannounced, when a new revision answers the same", async () => {
  const cache = new FilesCache();
  let notified = 0;
  cache.subscribe("a", () => notified++);
  const answer = { paths: ["x"] };
  cache.load({ key: "a", revision: 1, request: async () => answer });
  await settle();
  expect(notified).toBe(1);
  // A tool round bumps the revision without changing this file: what is shown stays, so its view doesn't re-render.
  cache.load({
    key: "a",
    revision: 2,
    request: async () => ({ paths: ["x"] }),
  });
  await settle();
  expect(cache.get("a")?.value).toBe(answer);
  expect(notified).toBe(1);
});

it("drops an older answer that arrives after a newer request", async () => {
  const cache = new FilesCache();
  const older = manual("a", 1),
    newer = manual("a", 2);
  cache.load(older.query);
  cache.load(newer.query);
  newer.calls[0]?.resolve("new");
  older.calls[0]?.resolve("old");
  await settle();
  expect(cache.get("a")?.value).toBe("new");
});

it("keeps the last value beside a failed refresh until a retry answers", async () => {
  const cache = new FilesCache();
  const first = manual("a", 1);
  cache.load(first.query);
  first.calls[0]?.resolve("one");
  await settle();
  const second = manual("a", 2);
  cache.load(second.query);
  second.calls[0]?.reject(new Error("offline"));
  await settle();
  expect(cache.get("a")).toEqual({
    value: "one",
    error: "offline",
  });
  cache.load(second.query);
  expect(second.calls).toHaveLength(1);
  cache.load(second.query, true);
  second.calls[1]?.resolve("two");
  await settle();
  expect(cache.get("a")).toEqual({ value: "two" });
});

it("evicts the least recently used answers nobody shows past the budget", async () => {
  const cache = new FilesCache(20);
  const stop = cache.subscribe("shown", () => {});
  for (const key of ["shown", "old", "new"]) {
    const { query, calls } = manual(key, 1);
    cache.load(query);
    calls[0]?.resolve("x".repeat(8));
    await settle();
  }
  expect(cache.get("shown")?.value).toBeDefined();
  expect(cache.get("old")).toBeUndefined();
  expect(cache.get("new")?.value).toBeDefined();
  stop();
});
