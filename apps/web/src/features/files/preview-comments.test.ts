import { expect, it } from "vitest";
import type { ReviewComment } from "@plugins/chat/contract";
import {
  previewComments,
  removeSentPreviewComments,
  setPreviewComments,
} from "./preview-comments";

const comment = (id: string, text: string): ReviewComment => ({
  id,
  path: "a.ts",
  view: "file",
  stage: null,
  commit: null,
  side: "additions",
  start: 1,
  end: 1,
  quote: "a",
  text,
  createdAt: 0,
});

it("a sent first message removes only the comments it carried, as they were", () => {
  // The composer read these, then waited on file reads while the panel stayed editable.
  const sent = [comment("sent", "Fix"), comment("edited", "Before")];
  setPreviewComments("p", [
    ...sent.slice(0, 1),
    comment("edited", "After"),
    comment("added", "New"),
  ]);
  removeSentPreviewComments("p", sent);
  expect(previewComments("p").map((c) => `${c.id}:${c.text}`)).toEqual([
    "edited:After",
    "added:New",
  ]);
});
