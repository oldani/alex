// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useOptimisticCall } from "./optimistic";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** A deferred call: the test decides when and how it settles. */
function deferred() {
  let resolve: () => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
type Api = {
  errors: unknown[];
  rename?: (title: string, call: () => Promise<unknown>) => void;
  commit?: (title: string) => void;
};
function Title({ api }: { api: Api }) {
  // The server's value; a successful call commits it before it answers.
  const [real, setReal] = useState("Old");
  const [shown, run, pending] = useOptimisticCall(
    real,
    (_value, title: string) => title,
    (error) => api.errors.push(error),
  );
  api.rename = run;
  api.commit = setReal;
  return <p data-pending={pending}>{shown}</p>;
}
let container: HTMLDivElement | undefined;
afterEach(() => {
  container?.remove();
});
function mount() {
  const api: Api = { errors: [] };
  container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<Title api={api} />));
  const paragraph = () => container?.querySelector("p");
  return {
    api,
    text: () => paragraph()?.textContent,
    pending: () => paragraph()?.dataset.pending,
  };
}

describe("useOptimisticCall", () => {
  it("shows the guess, then the answer's value", async () => {
    const { api, text, pending } = mount();
    const call = deferred();
    await act(async () => api.rename?.("New", () => call.promise));
    expect(text()).toBe("New");
    expect(pending()).toBe("true");
    await act(async () => {
      api.commit?.("New (server)");
      call.resolve();
    });
    expect(text()).toBe("New (server)");
    expect(pending()).toBe("false");
  });

  it("rolls back a failed call and reports its error", async () => {
    const { api, text } = mount();
    const call = deferred();
    await act(async () => api.rename?.("New", () => call.promise));
    expect(text()).toBe("New");
    await act(async () => call.reject(new Error("Worker failed")));
    expect(text()).toBe("Old");
    expect(api.errors).toHaveLength(1);
  });
});
