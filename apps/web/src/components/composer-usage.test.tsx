// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { ModelUsage } from "@plugins/providers/contract";
import { ComposerUsage } from "./composer-usage";

const { usage } = vi.hoisted(() => ({ usage: vi.fn() }));
vi.mock("@/lib/chord", () => {
  const ref = { usage };
  return { useContract: () => ({ ref }) };
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function deferredUsage() {
  let resolve = (_usage: ModelUsage) => {};
  const promise = new Promise<ModelUsage>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it("clears usage on model change and ignores the previous model's late response", async () => {
  const oldRefresh = deferredUsage();
  const selected = deferredUsage();
  usage
    .mockResolvedValueOnce({
      status: "available",
      windows: [
        {
          kind: "five_hour",
          percentLeft: 18,
          resetsAt: Date.now() + 3_600_000,
        },
        { kind: "weekly", percentLeft: 60 },
      ],
    })
    .mockReturnValueOnce(oldRefresh.promise)
    .mockReturnValueOnce(selected.promise);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <ComposerUsage model={{ provider: "first", modelId: "one" }} />,
      ),
    );
    expect(container.textContent).toBe("18% left");
    expect(container.querySelector("progress")?.position).toBe(0.18);
    expect(document.body.textContent).not.toContain("60% left");
    await act(async () => container.querySelector("button")?.click());
    expect(document.body.textContent).toContain("5h: 18% left");
    expect(document.body.textContent).toContain("resets in");
    expect(document.body.textContent).toContain("Weekly: 60% left");
    await act(async () =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await act(async () =>
      root.render(
        <ComposerUsage model={{ provider: "second", modelId: "two" }} />,
      ),
    );
    expect(document.body.textContent).not.toContain("18% left");
    await act(async () =>
      selected.resolve({
        status: "available",
        windows: [{ kind: "weekly", percentLeft: 74 }],
      }),
    );
    await act(async () =>
      oldRefresh.resolve({
        status: "available",
        windows: [{ kind: "five_hour", percentLeft: 0 }],
      }),
    );
    expect(document.body.textContent).not.toContain("74% left");
    await act(async () => container.querySelector("button")?.click());
    expect(document.body.textContent).toContain("74% left");
    const bar = document.querySelector('[role="progressbar"]');
    expect(bar?.getAttribute("aria-label")).toBe("Weekly usage limit");
    expect(bar?.getAttribute("aria-valuenow")).toBe("74");
    expect(bar?.getAttribute("aria-valuetext")).toBe("74% left");
    expect(container.textContent).not.toContain("5h");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
