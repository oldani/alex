// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { usePanel } from "@/lib/panel";
import ArtifactPanel, { type ArtifactsView } from "./artifact-panel";
import { ArtifactsContext, type ArtifactsState } from "./use-artifacts";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const chart = {
  id: "chart",
  kind: "html" as const,
  title: "Chart",
  version: 2,
  createdAt: 0,
  updatedAt: 0,
  deleted: false,
};
const state: ArtifactsState = {
  conversation: "c-1",
  ready: true,
  artifacts: [chart],
  shown: [chart],
  find: (id) => (id === chart.id ? chart : undefined),
  read: async () => "",
};
function Page() {
  const { panel } = usePanel();
  return (
    <SidebarProvider>
      <main>
        <button type="button">In the chat</button>
      </main>
      {panel && <ArtifactPanel panel={panel as ArtifactsView} />}
    </SidebarProvider>
  );
}
const popped = () =>
  new Promise<void>((resolve) =>
    addEventListener("popstate", () => resolve(), { once: true }),
  );
afterEach(() => history.replaceState(null, "", "/"));

it("goes full screen and back in the same frame, as a modal that returns focus", async () => {
  history.replaceState(
    { "alex.panel": { panel: { view: "artifact", id: "chart" } } },
    "",
    "/c/c-1",
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <ArtifactsContext.Provider value={state}>
        <Page />
      </ArtifactsContext.Provider>,
    ),
  );
  const frame = host.querySelector("iframe");
  expect(frame?.getAttribute("src")).toContain("version=2");
  const enlarge = host.querySelector<HTMLButtonElement>(
    '[aria-label="Full screen"]',
  );
  enlarge?.focus();
  await act(async () => enlarge?.click());
  const dialog = host.querySelector('[role="dialog"]');
  expect(dialog).not.toBeNull();
  // The page in the frame keeps its state: the frame is the same element.
  expect(host.querySelector("iframe")).toBe(frame);
  expect(host.querySelector("main")?.hasAttribute("inert")).toBe(true);
  expect(document.activeElement).toBe(dialog);

  // Escape pressed inside the page reaches the app as the frame's message.
  await act(async () => {
    const back = popped();
    dispatchEvent(
      new MessageEvent("message", {
        source: frame?.contentWindow ?? null,
        data: { channel: "alex-artifact", type: "escape" },
      }),
    );
    await back;
  });
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(host.querySelector("iframe")).toBe(frame);
  expect(host.querySelector("main")?.hasAttribute("inert")).toBe(false);
  expect(document.activeElement).toBe(enlarge);
  act(() => root.unmount());
  host.remove();
});

it("leaves full screen on Escape in the app, without passing it on", async () => {
  history.replaceState(
    { "alex.panel": { panel: { view: "artifact", id: "chart", full: true } } },
    "",
    "/c/c-1",
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <ArtifactsContext.Provider value={state}>
        <Page />
      </ArtifactsContext.Provider>,
    ),
  );
  let passed = false;
  const shortcut = (event: KeyboardEvent) => {
    passed = !event.defaultPrevented;
  };
  addEventListener("keydown", shortcut);
  await act(async () =>
    host.querySelector('[role="dialog"]')?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  removeEventListener("keydown", shortcut);
  expect(passed).toBe(false);
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(history.state["alex.panel"].panel).toEqual({
    view: "artifact",
    id: "chart",
  });
  act(() => root.unmount());
  host.remove();
});
