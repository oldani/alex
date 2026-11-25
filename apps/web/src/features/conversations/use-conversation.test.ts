import { afterEach, expect, it, vi } from "vitest";

/** A watchable the test sets by hand, shaped as `watchStore` gives it to the replica. */
function source<T>(initial?: T) {
  const listeners = new Set<() => void>();
  return {
    value: initial,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot() {
      return this.value;
    },
    set(value: T) {
      this.value = value;
      for (const listener of listeners) listener();
    },
  };
}
type Ref = ReturnType<typeof ref>;
const ref = () => ({
  state: source(),
  view: source(),
  context: source(),
  retry: vi.fn(),
  release: vi.fn(),
});
const held = new Map<string, Ref>();
vi.mock("@earendil-works/chord/react", () => ({
  watchStore: (watchable: unknown) => watchable,
}));
vi.mock("@/lib/chord", () => ({
  host: {
    hold: (_type: unknown, params: { branch: string }) => {
      const value = ref();
      held.set(params.branch, value);
      return value;
    },
  },
  useOptionalHold: () => undefined,
}));
const { createReplica } = await import("./use-conversation");
afterEach(() => held.clear());

const view = (id: number) => ({
  conversation: { id },
  entries: [],
  docs: {},
});

it("keeps the previous branch shown until the next one loads, and says why it doesn't", () => {
  const chat = {
    ...ref(),
    meta: source(),
    stats: source(),
    draft: source(),
    comments: source(),
    branches: source(),
  };
  const replica = createReplica(chat as never, "c");
  const stop = replica.connect();
  chat.branches.set({ current: "1", branches: [] });
  held.get("1")?.view.set(view(1));
  expect(replica.getSnapshot().view?.conversation.id).toBe(1);
  chat.branches.set({ current: "2", branches: [] });
  expect(replica.getSnapshot().switching).toEqual({ branch: "2" });
  // The next branch fails before its first view: the old one stays, the failure shows.
  held.get("2")?.state.set({
    kind: "failed",
    cause: { error: { message: "Branch not found" } },
  });
  expect(replica.getSnapshot()).toMatchObject({
    view: { conversation: { id: 1 } },
    switching: { branch: "2", error: "Branch not found" },
  });
  replica.retrySwitch();
  expect(held.get("2")?.retry).toHaveBeenCalled();
  expect(replica.getSnapshot().switching).toEqual({ branch: "2" });
  held.get("2")?.view.set(view(2));
  expect(replica.getSnapshot()).toMatchObject({
    view: { conversation: { id: 2 } },
    switching: undefined,
    transcriptError: "",
  });
  expect(held.get("1")?.release).toHaveBeenCalled();
  stop();
  expect(held.get("2")?.release).toHaveBeenCalled();
});
