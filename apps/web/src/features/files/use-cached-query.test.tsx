// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { FilesCache, type Query } from "./files-cache";
import { useCachedQuery } from "./use-conversation-files";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function View({ cache, query }: { cache: FilesCache; query: Query<string> }) {
  const { value, error } = useCachedQuery(cache, query);
  return (
    <p>
      {value ?? "loading"}
      {error ? ` (${error})` : ""}
    </p>
  );
}
/** The folder as the server answers it at each revision. */
function folder(answers: Record<number, () => Promise<string>>) {
  return (revision: number): Query<string> => ({
    key: "listing",
    revision,
    request: answers[revision] ?? (() => Promise.reject(new Error("?"))),
  });
}

it("ignores a late older revision and keeps the last answer when a refresh fails", async () => {
  const cache = new FilesCache();
  let release = (_value: string) => {};
  const old = new Promise<string>((resolve) => {
    release = resolve;
  });
  const at = folder({
    1: () => old,
    2: async () => "new",
    3: () => Promise.reject(new Error("offline")),
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    cache.load(at(1));
    await act(async () => root.render(<View cache={cache} query={at(1)} />));
    expect(host.textContent).toBe("loading");
    await act(async () => root.render(<View cache={cache} query={at(2)} />));
    expect(host.textContent).toBe("new");
    await act(async () => release("old"));
    expect(host.textContent).toBe("new");
    await act(async () => root.render(<View cache={cache} query={at(3)} />));
    expect(host.textContent).toBe("new (offline)");
  } finally {
    act(() => root.unmount());
  }
});
