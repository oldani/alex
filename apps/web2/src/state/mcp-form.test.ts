import { describe, expect, it } from "vitest";
import { draftOf, inputOf } from "./mcp-form";

describe("MCP server form", () => {
  it("sends a command's arguments back exactly as stored", () => {
    const args = ["", "  padded ", "two\nlines", "--flag"];
    const input = inputOf(
      draftOf({
        name: "files",
        enabled: true,
        config: {
          kind: "stdio",
          command: "npx",
          args,
          env: [],
          cwd: null,
          shared: false,
          timeoutSeconds: null,
          description: null,
        },
      }),
    );
    expect(input.kind === "stdio" && input.args).toEqual(args);
  });

  it("keeps stored secrets the owner didn't retype, and sends the ones typed", () => {
    const draft = draftOf({
      name: "github",
      enabled: true,
      config: {
        kind: "http",
        url: "https://example.com/mcp",
        headers: [
          { key: "Authorization", set: true },
          { key: "X-Team", set: true },
        ],
        oauth: null,
        shared: true,
        timeoutSeconds: null,
        description: null,
      },
    });
    // The page never has the values: the rows start empty.
    expect(draft.headers.map((h) => h.value)).toEqual(["", ""]);
    draft.headers[1] = { key: "X-Team", value: "platform", stored: true };
    draft.headers.push({ key: "X-New", value: "", stored: false });
    const input = inputOf(draft);
    expect(input.kind === "http" && input.headers).toEqual([
      { key: "Authorization", value: null },
      { key: "X-Team", value: "platform" },
      { key: "X-New", value: "" },
    ]);
  });
});
