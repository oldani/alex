import type { ConversationId } from "@alex/app/v1";
import type { WorkingChange } from "@plugins/files/contract";
import { render, screen } from "@solidjs/testing-library";
import { createRoot, createSignal, flush } from "solid-js";
import { expect, it } from "vitest";
import type { AppData } from "@/data/app-data";
import type { CheckoutFiles } from "@/data/checkout";
import { AppStateContext, type AppState } from "@/state/app-state";
import { createFolder } from "@/state/folder";
import { FolderPanels } from "./side-panel";

const change: WorkingChange = {
  path: "src/app.ts",
  status: "modified",
  staged: null,
  unstaged: "modified",
};

it("shows the owner's folder at once, and a new conversation row doesn't make the panel again", () => {
  let watches = 0;
  const data = {
    checkout: {
      // The owner's unwatched folder already has its state.
      useFiles: () =>
        ({
          error: () => "",
          retry: () => {},
          repo: () => ({ branch: "main", head: "abc1234" }),
          revision: () => 1,
          changes: () => [change],
          staged: () => 0,
          truncated: () => false,
          log: () => new Promise(() => {}),
        }) as unknown as CheckoutFiles,
      // The watched reference never answers: nothing may wait for it.
      useWatch: () => void (watches += 1),
    },
  } as unknown as AppData;
  const [row, setRow] = createSignal({ projectId: "p1", updatedAt: 1 });
  const folder = createRoot(() =>
    createFolder(data, () => ({ conversation: "c1" as ConversationId })),
  );
  const state = {
    data,
    conversation: () => ({ row, folder, comments: undefined }),
    panel: {
      views: () => [],
      setViews: () => {},
      show: () => {},
      close: () => {},
    },
    sections: { open: () => true, setOpen: () => {} },
    toaster: () => {},
    now: () => 0,
  } as unknown as AppState;

  render(() => (
    <AppStateContext value={state}>
      <FolderPanels kind="changes" conversationId="c1" />
    </AppStateContext>
  ));
  const shown = screen.getByText("app.ts");
  expect(screen.queryByText("Working tree clean")).toBeNull();

  setRow({ projectId: "p1", updatedAt: 2 });
  flush();
  expect(screen.getByText("app.ts")).toBe(shown);
  expect(watches).toBe(1);
});
