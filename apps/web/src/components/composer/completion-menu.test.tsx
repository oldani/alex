import type { FileSuggestion } from "@alex/app/v1";
import { render, screen, waitFor } from "@solidjs/testing-library";
import { button } from "@ui-sdk/core/button";
import { mount } from "@ui-sdk/core/testing";
import { describe, expect, it } from "vitest";
import { textFieldAdapter } from "@/components/ui/trigger-menu";
import type { Completions } from "@/state/completions";
import { CompletionMenu } from "./completion-menu";

const tree: Record<string, FileSuggestion[]> = {
  "": [
    { kind: "directory", path: "src" },
    { kind: "file", path: "README.md" },
  ],
  "src/": [{ kind: "file", path: "src/main.ts" }],
  "src/m": [{ kind: "file", path: "src/main.ts" }],
};

describe("CompletionMenu", () => {
  it("lists a folder's files in the open menu after Tab chooses it", async () => {
    // ui-sdk's input sends events the editor takes as typed; user-event's aren't trusted.
    const input = mount(button, {}, "<root>input</root>");
    const asked: string[] = [];
    const completions: Completions = {
      slash: () => [],
      files: (query) => {
        asked.push(query);
        // The folder's walk hasn't reached README.md at the first ask.
        const first = query === "" && !asked.slice(0, -1).includes("");
        return Promise.resolve({
          items: first ? (tree[""] ?? []).slice(0, 1) : (tree[query] ?? []),
          complete: !first,
        });
      },
      refresh() {},
    };
    const textarea = document.createElement("textarea");
    document.body.append(textarea);
    render(() => (
      <CompletionMenu
        completions={completions}
        anchor={textarea}
        editor={textFieldAdapter(textarea)}
      />
    ));
    textarea.focus();
    await input.type("@");
    await screen.findByRole("option", { name: "src" });
    // An incomplete answer is asked again: the walk found more.
    await screen.findByRole("option", { name: "README.md" });
    const list = screen.getByRole("listbox");
    await input.keys("Tab");
    expect(textarea.value).toBe("@src/");
    await screen.findByRole("option", { name: "src/main.ts" });
    expect(screen.queryByRole("option", { name: "README.md" })).toBeNull();
    // The menu stayed open: the same list, not one closed and opened again.
    expect(screen.getByRole("listbox")).toBe(list);
    // The same files for a longer query: the search ends without the list changing.
    await input.type("m");
    await waitFor(() => expect(asked).toContain("src/m"));
    await waitFor(() => expect(screen.queryByText("Searching…")).toBeNull());
    await input.keys("Enter");
    expect(textarea.value).toBe("@src/main.ts ");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(asked).toEqual(["", "", "src/", "src/m"]);
    textarea.remove();
    input.unmount();
  });

  it("runs a command chosen with Tab instead of writing it", async () => {
    const input = mount(button, {}, "<root>input</root>");
    const ran: string[] = [];
    const completions: Completions = {
      slash: () => [
        { name: "tree", description: "Pick a message", kind: "command" },
      ],
      files: () => Promise.resolve({ items: [], complete: true }),
      refresh() {},
    };
    const textarea = document.createElement("textarea");
    document.body.append(textarea);
    const editor = textFieldAdapter(textarea);
    render(() => (
      <CompletionMenu
        completions={completions}
        anchor={textarea}
        editor={editor}
        onCommand={(item, match) => {
          ran.push(item.name);
          editor.replace(match, "");
          return true;
        }}
      />
    ));
    textarea.focus();
    await input.type("/tr");
    await screen.findByRole("option", { name: /tree/ });
    await input.keys("Tab");
    expect(ran).toEqual(["tree"]);
    expect(textarea.value).toBe("");
    textarea.remove();
    input.unmount();
  });
});
