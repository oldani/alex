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

it("shows a prefetched answer, then follows a new revision", async () => {
  const cache = new FilesCache();
  const at = folder({
    1: async () => "before",
    2: async () => "after",
  });
  // A tap prefetched at revision 1; the folder changed before the view mounted.
  cache.load(at(1));
  await act(async () => {});
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<View cache={cache} query={at(1)} />));
  expect(host.textContent).toBe("before");
  await act(async () => root.render(<View cache={cache} query={at(2)} />));
  expect(host.textContent).toBe("after");
  act(() => root.unmount());
});

it("keeps the last answer beside a failed refresh", async () => {
  const cache = new FilesCache();
  const at = folder({
    1: async () => "contents",
    2: () => Promise.reject(new Error("offline")),
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<View cache={cache} query={at(1)} />));
  await act(async () => root.render(<View cache={cache} query={at(2)} />));
  expect(host.textContent).toBe("contents (offline)");
  act(() => root.unmount());
});
