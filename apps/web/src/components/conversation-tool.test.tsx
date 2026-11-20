// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
vi.mock("@pierre/diffs/react", () => ({
  PatchDiff: ({ patch }: { patch: string }) => (
    <div data-testid="pierre-patch">{patch}</div>
  ),
  File: () => null,
  WorkerPoolContextProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));
import { renderToStaticMarkup } from "react-dom/server";
import type { RenderItem } from "@/features/conversations/selectors";
import { ConversationTool } from "./conversation-tool";
import {
  ArtifactsContext,
  type ArtifactsState,
} from "@/features/artifacts/use-artifacts";

type ToolItem = Extract<RenderItem, { kind: "toolCall" }>;
function item(): ToolItem {
  return {
    kind: "toolCall",
    key: "cm",
    call: {
      type: "toolCall",
      id: "cm",
      name: "codemode",
      arguments: {
        code: Array.from(
          { length: 12 },
          (_, i) => `const line${i} = ${i};`,
        ).join("\n"),
      },
    },
    nested: Array.from({ length: 10 }, (_, i) => ({
      key: String(i),
      name: `tool${i}`,
      args: "{}",
      durationMs: 4,
      status: i === 0 || i === 9 ? "error" : i === 8 ? "cancelled" : "ok",
      ...(i === 0 || i === 9 ? { error: `Failure detail ${i}` } : {}),
    })),
    result: {
      role: "toolResult",
      toolCallId: "cm",
      toolName: "codemode",
      content: [
        {
          type: "text",
          text: "Script completed\nWall time 1.2 seconds\nOutput:\n",
        },
        {
          type: "text",
          text: Array.from({ length: 8 }, (_, i) => `Output line ${i}`).join(
            "\n",
          ),
        },
      ],
      details: { fullOutputPath: "/tmp/full-output.txt" },
      isError: false,
      timestamp: 0,
      durationMs: 1200,
    },
  };
}

it("renders edit details.patch through the lazy Pierre component", async () => {
  const value = item();
  value.call = {
    type: "toolCall",
    id: "edit",
    name: "edit",
    arguments: { path: "a.ts" },
  };
  if (!value.result) throw new Error("Missing result");
  value.result.details = {
    patch: "--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new\n",
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<ConversationTool item={value} expanded />);
  });
  // Let the lazy module resolve before checking its mocked surface.
  await vi.waitFor(() =>
    expect(
      container.querySelector('[data-testid="pierre-patch"]'),
    ).not.toBeNull(),
  );
  expect(container.textContent).toContain("edit · a.ts +1 −1");
  await act(async () => root.unmount());
  container.remove();
});
it("shows parked tools and nested calls as waiting instead of running", () => {
  const { result: _, nested: _nested, ...tool } = item();
  const standard = renderToStaticMarkup(
    <ConversationTool
      item={{
        ...tool,
        call: { ...tool.call, name: "read" },
        slot: { callId: tool.call.id, name: "read", status: "sleeping" },
      }}
      expanded
    />,
  );
  expect(standard).toContain("Waiting…");
  expect(standard).not.toContain("Running…");

  const codemode = renderToStaticMarkup(
    <ConversationTool
      item={{
        ...tool,
        slot: { callId: tool.call.id, name: "codemode", status: "waiting" },
        nested: [{ key: "child", name: "read", args: "{}", status: "waiting" }],
      }}
      expanded
    />,
  );
  expect(codemode.match(/Waiting…/g)).toHaveLength(2);
  expect(codemode).not.toContain("Running…");
});

describe("codemode presentation", () => {
  it("keeps recent calls and every failure count visible in a successful compact result", () => {
    const html = renderToStaticMarkup(
      <ConversationTool item={item()} expanded={false} />,
    );
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("2 failed");
    expect(html).toContain("2 earlier calls");
    expect(html).not.toContain("expand to show");
    expect(html).not.toContain("Expand for full details");
    expect(html).toContain("tool9");
    expect(html).toContain("error: ");
    expect(html).toContain("cancelled: ");
    expect(html).toContain("Took 1.2 s");
    expect(html).toContain("const line9");
    expect(html).not.toContain("const line10");
    expect(html).toContain("Output line 4");
    expect(html).not.toContain("Output line 5");
    expect(html).not.toContain("Failure detail");
    expect(html).not.toContain("Script completed");
    expect(html).toContain("/tmp/full-output.txt");
  });

  it("expands the full script, call list, error details, and output", () => {
    const html = renderToStaticMarkup(
      <ConversationTool item={item()} expanded />,
    );
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("const line11");
    expect(html).toContain("tool0");
    expect(html).toContain("Failure detail 0");
    expect(html).toContain("Failure detail 9");
    expect(html).toContain("Output line 7");
    expect(html).not.toContain("earlier calls");
  });

  it("shows running nested progress without requiring expansion", () => {
    const value = item();
    delete value.result;
    value.slot = { callId: "cm", name: "codemode", status: "running" };
    value.nested = [
      {
        key: "cm/c1",
        name: "bash",
        args: "{}",
        status: "running",
        output: "partial",
      },
    ];
    const compact = renderToStaticMarkup(
      <ConversationTool item={value} expanded={false} />,
    );
    expect(compact).toContain('aria-expanded="false"');
    expect(compact).toContain('data-status="running"');
    expect(compact).toContain("bash");
    const expanded = renderToStaticMarkup(
      <ConversationTool item={value} expanded />,
    );
    expect(expanded).toContain("partial");
  });

  it("keeps harness diagnostics visible even without script output", () => {
    const value = item();
    if (!value.result) throw new Error("Missing fixture result");
    value.result.isError = true;
    value.result.content = [
      { type: "text", text: "<harness>validation failure</harness>" },
    ];
    value.data = {
      diagnostics: [
        {
          code: "invalid_arguments",
          severity: "error",
          message: "code must be a string",
        },
      ],
    };
    const html = renderToStaticMarkup(
      <ConversationTool item={value} expanded={false} />,
    );
    expect(html).toContain("code must be a string");
    expect(html).not.toContain("&lt;harness&gt;");
  });

  it("opens script failures by default and preserves unformatted error results", () => {
    const value = item();
    if (!value.result) throw new Error("Missing fixture result");
    value.result.isError = true;
    value.result.content = [{ type: "text", text: "Invalid options line" }];
    const html = renderToStaticMarkup(
      <ConversationTool item={value} expanded={false} />,
    );
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Invalid options line");
  });
});

describe("artifact cards", () => {
  const chart = {
    id: "chart",
    kind: "html" as const,
    title: "Chart",
    version: 2,
  };
  function state(deleted = false): ArtifactsState {
    const artifacts = [{ ...chart, createdAt: 0, updatedAt: 0, deleted }];
    return {
      conversation: "c-1",
      ready: true,
      artifacts,
      shown: artifacts.filter((a) => !a.deleted),
      find: (id) => artifacts.find((a) => a.id === id),
      read: async () => "",
    };
  }
  function render(value: ToolItem, artifacts = state()) {
    vi.stubGlobal("IntersectionObserver", undefined);
    try {
      return renderToStaticMarkup(
        <ArtifactsContext.Provider value={artifacts}>
          <ConversationTool item={value} expanded={false} />
        </ArtifactsContext.Provider>,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  }
  function direct(name: string): ToolItem {
    return {
      kind: "toolCall",
      key: "a",
      call: {
        type: "toolCall",
        id: "a",
        name,
        arguments: { id: "chart" },
      },
      result: {
        role: "toolResult",
        toolCallId: "a",
        toolName: name,
        content: [{ type: "text", text: "Wrote artifact" }],
        details: { artifact: chart },
        isError: false,
        timestamp: 0,
      },
    };
  }

  it.each(["artifact_write", "artifact_edit"])(
    "shows the version %s wrote",
    (name) => {
      const html = render(direct(name));
      expect(html).toContain("artifact · Chart v2");
      expect(html).toContain('sandbox="allow-scripts');
      expect(html).toContain(
        'src="/artifact-frame?conversation=c-1&amp;id=chart&amp;version=2"',
      );
      expect(html).toContain("Open in new tab");
    },
  );

  it("says when the artifact was deleted, and keeps reads as plain calls", () => {
    expect(render(direct("artifact_edit"), state(true))).toContain(
      "Artifact deleted",
    );
    expect(render(direct("artifact_read"))).not.toContain("<iframe");
  });

  it("shows each artifact a codemode script wrote", () => {
    const value = item();
    value.nested = [
      {
        key: "cm/c1",
        name: "artifact_write",
        args: "{}",
        status: "ok",
        details: { artifact: chart },
      },
      {
        key: "cm/c2",
        name: "artifact_read",
        args: "{}",
        status: "ok",
        details: { artifact: chart },
      },
    ];
    const html = render(value);
    expect(html.match(/<iframe/g)?.length).toBe(1);
    expect(html).toContain("version=2");
  });
});
