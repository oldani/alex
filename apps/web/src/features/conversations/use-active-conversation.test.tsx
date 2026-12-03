// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { constant, createHost } from "@alex/app/v1";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { HostProvider } from "@earendil-works/chord/react";
import {
  ConversationListView,
  type CatalogRow,
} from "@plugins/conversations/contract";
import type { ProjectsData } from "@/features/projects/use-projects";
import { useActiveConversation } from "./use-active-conversation";
import { useConversationList } from "./use-conversation-list";
import { updateConversation } from "./commands";

const id = "01900000-0000-7000-8000-000000000001";
const selected: CatalogRow = {
  id,
  title: "An older conversation",
  titleSource: "user",
  model: { provider: "faux", modelId: "faux-1" },
  thinking: "off",
  projectId: null,
  cwd: "/tmp",
  scratch: true,
  settled: false,
  createdAt: 1,
  updatedAt: 1,
  lastAnswer: 0,
  readThrough: 0,
};
const sidebar = constant({
  rows: [{ ...selected, id: "01900000-0000-7000-8000-000000000002" }],
  moreAfter: true,
});
const catalogRow = constant(selected);
const statuses = constant({});
const liveState = constant({ kind: "live" });
vi.mock("wouter", () => ({ useRoute: () => [true, { conversationId: id }] }));
vi.mock("@/lib/chord", () => ({
  useContract: (contract: unknown) => ({
    ref:
      contract === ConversationListView
        ? { state: liveState, list: sidebar }
        : { state: liveState, granted: new Set(["statuses"]), statuses },
    error: "",
  }),
  useOptionalHold: () => ({ row: catalogRow }),
}));
vi.mock("@earendil-works/chord/react", async (load) => ({
  ...(await load<typeof import("@earendil-works/chord/react")>()),
  useLive: (ref: unknown) => ref,
}));
vi.mock("./use-conversation", () => ({
  useReplica: () => undefined,
  useReplicaState: (
    _: unknown,
    select: (state: { meta: CatalogRow }) => unknown,
  ) => select({ meta: selected }),
}));
vi.mock("@/features/composer/use-outbox", () => ({
  useOutbox: () => ({ pending: [] }),
}));
vi.mock("@/features/composer/use-conversation-starts", () => ({
  useConversationStart: () => undefined,
}));
vi.mock("./commands", () => ({ updateConversation: vi.fn() }));

const projects: ProjectsData = {
  projects: [],
  projectsLoading: false,
  projectsError: "",
  renameProject: vi.fn(),
  removeProject: vi.fn(),
  reloadProjects: vi.fn(),
};
function Conversation() {
  const list = useConversationList(projects);
  const active = useActiveConversation(list, projects);
  return (
    <>
      <output>{active.conversation?.status}</output>
      <aside>{list.conversations.map((row) => row.status).join(", ")}</aside>
      <button type="button" onClick={active.settle}>
        Settle
      </button>
      {list.error && <p role="alert">{list.error}</p>}
    </>
  );
}

it("settles an off-page conversation immediately and rolls back a refused edit", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let reject = (_: Error) => {};
  const promise = new Promise<Awaited<ReturnType<typeof updateConversation>>>(
    (_, fail) => {
      reject = fail;
    },
  );
  vi.mocked(updateConversation).mockReturnValueOnce(promise);
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  const host = createHost({ onError: console.error });
  try {
    await act(async () =>
      root.render(
        <HostProvider host={host}>
          <Conversation />
        </HostProvider>,
      ),
    );
    expect(node.querySelector("output")?.textContent).toBe("waiting");
    expect(node.querySelector("aside")?.textContent).toBe("waiting");
    await act(async () => node.querySelector("button")?.click());
    expect(updateConversation).toHaveBeenCalledWith(id, { settled: true });
    expect(node.querySelector("output")?.textContent).toBe("settled");
    expect(node.querySelector("aside")?.textContent).toBe("waiting");
    await act(async () => reject(new Error("The worker refused the edit")));
    expect(node.querySelector("output")?.textContent).toBe("waiting");
    expect(node.querySelector('[role="alert"]')?.textContent).toBe(
      "The worker refused the edit",
    );
  } finally {
    await act(async () => root.unmount());
    await host.close(BACKGROUND_CONTEXT);
    node.remove();
    vi.unstubAllGlobals();
  }
});
