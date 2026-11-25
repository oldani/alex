// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { type Panel, parentOf, readPanel, usePanel } from "@/lib/panel";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let api: ReturnType<typeof usePanel>;
function Probe() {
  api = usePanel();
  return <p>{JSON.stringify(api.panel)}</p>;
}
const popped = () =>
  new Promise<void>((resolve) =>
    addEventListener("popstate", () => resolve(), { once: true }),
  );
afterEach(() => history.replaceState(null, "", "/"));

it("steps into views and back out without changing the address", async () => {
  history.replaceState(null, "", "/c/abc");
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<Probe />));
  const start = history.length;
  await act(async () => api.open({ view: "files" }));
  const file: Panel = { view: "files", path: "src/a.ts" };
  await act(async () => api.open(file));
  expect(location.pathname).toBe("/c/abc");
  expect(history.length).toBe(start + 2);
  expect(api.panel).toEqual(file);
  // Up from a file it was opened from pops, as the browser's Back does.
  await act(async () => {
    const back = popped();
    api.leave(parentOf(file));
    await back;
  });
  expect(api.panel).toEqual({ view: "files" });
  // A history entry keeps its view, as it does across a reload.
  expect(JSON.stringify(history.state)).toContain('"view":"files"');
  await act(async () => api.open({ view: "artifacts" }));
  await act(async () => api.open({ view: "artifact", id: "chart" }));
  const artifactLength = history.length;
  await act(async () =>
    api.replace({ view: "artifact", id: "chart", version: 1 }),
  );
  expect(history.length).toBe(artifactLength);
  expect(api.panel).toEqual({ view: "artifact", id: "chart", version: 1 });
  await act(async () => {
    const back = popped();
    api.leave({ view: "artifacts" });
    await back;
  });
  expect(api.panel).toEqual({ view: "artifacts" });
  act(() => root.unmount());
});

it("goes up in place when the entry wasn't opened from its parent", async () => {
  history.replaceState(
    { "alex.panel": { panel: { view: "commit", hash: "abc1234", path: "a" } } },
    "",
    "/?project=repo&worktree=1",
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<Probe />));
  const length = history.length;
  await act(async () => api.leave({ view: "commit", hash: "abc1234" }));
  expect(history.length).toBe(length);
  expect(api.panel).toEqual({ view: "commit", hash: "abc1234" });
  expect(location.search).toBe("?project=repo&worktree=1");
  await act(async () => api.open({ view: "files" }));
  expect(location.search).toBe("?project=repo&worktree=1");
  act(() => root.unmount());
});

it("validates restored file and artifact panels and reads their parents", () => {
  expect(readPanel({ view: "files", path: "src/a #.ts" })).toEqual({
    view: "files",
    path: "src/a #.ts",
  });
  expect(readPanel({ view: "commit", hash: "abc1234" })).toEqual({
    view: "commit",
    hash: "abc1234",
  });
  expect(readPanel({ view: "changes", path: "a", stage: "staged" })).toEqual({
    view: "changes",
    path: "a",
    stage: "staged",
  });
  expect(readPanel({ view: "changes", path: "a", stage: "index" })).toEqual({
    view: "changes",
    path: "a",
  });
  expect(readPanel({ view: "files", path: "a", stage: "staged" })).toEqual({
    view: "files",
    path: "a",
  });
  expect(readPanel({ view: "commit", hash: "HEAD" })).toBeNull();
  expect(readPanel({ view: "files", path: "" })).toBeNull();
  expect(readPanel({ view: "tab" })).toBeNull();
  expect(readPanel("files")).toBeNull();
  expect(parentOf({ view: "files", path: "a" })).toEqual({ view: "files" });
  expect(parentOf({ view: "changes" })).toBeNull();
  expect(parentOf({ view: "commit", hash: "abc1234", path: "a" })).toEqual({
    view: "commit",
    hash: "abc1234",
  });
  expect(parentOf({ view: "commit", hash: "abc1234" })).toEqual({
    view: "changes",
  });
  expect(readPanel({ view: "artifacts" })).toEqual({ view: "artifacts" });
  expect(
    readPanel({ view: "artifact", id: "chart-2", version: 3, full: true }),
  ).toEqual({ view: "artifact", id: "chart-2", version: 3, full: true });
  expect(readPanel({ view: "artifact", id: "chart", full: false })).toEqual({
    view: "artifact",
    id: "chart",
  });
  expect(readPanel({ view: "artifact", id: "Bad Id" })).toBeNull();
  expect(readPanel({ view: "artifact", id: "a", version: 0 })).toBeNull();
  expect(
    parentOf({ view: "artifact", id: "a", version: 2, full: true }),
  ).toEqual({ view: "artifact", id: "a", version: 2 });
  expect(parentOf({ view: "artifact", id: "a" })).toEqual({
    view: "artifacts",
  });
  expect(parentOf({ view: "artifacts" })).toBeNull();
});
