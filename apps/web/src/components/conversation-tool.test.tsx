// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { RenderItem } from "@/features/conversations/selectors";
import {
  ArtifactsContext,
  type ArtifactsState,
} from "@/features/artifacts/use-artifacts";
import { ConversationTool } from "./conversation-tool";

type ToolItem = Extract<RenderItem, { kind: "toolCall" }>;

function item(name: string, text: string, isError = false) {
  return {
    kind: "toolCall",
    key: "call",
    call: { type: "toolCall", id: "call", name, arguments: {} },
    result: {
      role: "toolResult",
      toolCallId: "call",
      toolName: name,
      content: [{ type: "text", text }],
      isError,
      timestamp: 0,
    },
  } satisfies ToolItem;
}

it("opens script failures by default and shows unformatted error results", () => {
  const value = item("codemode", "Invalid options line", true);
  const html = renderToStaticMarkup(
    <ConversationTool item={value} expanded={false} />,
  );
  expect(html).toContain('aria-expanded="true"');
  expect(html).toContain("Invalid options line");
});

it("links directly to the artifact version a write or edit saved", () => {
  const chart = {
    id: "chart",
    kind: "html" as const,
    title: "Chart",
    version: 2,
  };
  const current = {
    ...chart,
    version: 3,
    createdAt: 0,
    updatedAt: 0,
    deleted: false,
  };
  const state: ArtifactsState = {
    conversation: "c-1",
    ready: true,
    artifacts: [current],
    shown: [current],
    find: (id) => (id === chart.id ? current : undefined),
    read: async () => "",
  };
  for (const name of ["artifact_write", "artifact_edit"]) {
    const tool = item(name, "Wrote artifact");
    const value = {
      ...tool,
      result: { ...tool.result, details: { artifact: chart } },
    };
    const html = renderToStaticMarkup(
      <ArtifactsContext.Provider value={state}>
        <ConversationTool item={value} expanded={false} />
      </ArtifactsContext.Provider>,
    );
    expect(html).toContain("Open in new tab");
    expect(html).toContain(
      'href="/artifact-frame?conversation=c-1&amp;id=chart&amp;version=2"',
    );
  }
});
