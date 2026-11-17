// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { type Panel, parentOf, usePanel } from "@/lib/panel";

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
  act(() => root.unmount());
});

it("goes up in place when the entry wasn't opened from its parent", async () => {
  history.replaceState(
    { "alex.panel": { panel: { view: "commit", hash: "abc1234", path: "a" } } },
    "",
    "/c/abc",
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<Probe />));
  const length = history.length;
  await act(async () => api.leave({ view: "commit", hash: "abc1234" }));
  expect(history.length).toBe(length);
  expect(api.panel).toEqual({ view: "commit", hash: "abc1234" });
  act(() => root.unmount());
});

it("changes an artifact's version in place and keeps where Back goes", async () => {
  history.replaceState(null, "", "/c/abc");
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<Probe />));
  await act(async () => api.open({ view: "artifacts" }));
  await act(async () => api.open({ view: "artifact", id: "chart" }));
  const length = history.length;
  await act(async () =>
    api.replace({ view: "artifact", id: "chart", version: 1 }),
  );
  expect(history.length).toBe(length);
  expect(api.panel).toEqual({ view: "artifact", id: "chart", version: 1 });
  await act(async () => {
    const back = popped();
    api.leave({ view: "artifacts" });
    await back;
  });
  expect(api.panel).toEqual({ view: "artifacts" });
  act(() => root.unmount());
});
