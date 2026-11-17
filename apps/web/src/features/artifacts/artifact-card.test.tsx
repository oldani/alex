// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ArtifactCard } from "./artifact-card";
import { ArtifactsContext, type ArtifactsState } from "./use-artifacts";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.unstubAllGlobals());

it("loads its frame once the card nears the view, and keeps it when it scrolls away", async () => {
  let report: (visible: boolean) => void = () => {};
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        report = (visible) => callback([{ isIntersecting: visible }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  const chart = { id: "chart", kind: "html" as const, title: "Chart" };
  const state: ArtifactsState = {
    conversation: "c-1",
    ready: true,
    artifacts: [],
    shown: [],
    find: () => undefined,
    read: async () => "",
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <ArtifactsContext.Provider value={state}>
        <ArtifactCard artifact={{ ...chart, version: 1 }} />
      </ArtifactsContext.Provider>,
    ),
  );
  expect(host.querySelector("iframe")).toBeNull();
  await act(async () => report(true));
  const frame = host.querySelector("iframe");
  expect(frame?.getAttribute("src")).toContain("version=1");
  await act(async () => report(false));
  expect(host.querySelector("iframe")).toBe(frame);
  act(() => root.unmount());
  host.remove();
});
