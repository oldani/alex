import { createRoot, flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { createViewStack } from "./view-stack";

describe("view stack", () => {
  it("builds on what it wrote within one handler, before the stack updates", () => {
    const stack = createRoot(() => createViewStack<string>());
    stack.open("new");
    stack.open("from");
    flush();
    // A second `/review` while a picker is open: only the new form shows.
    stack.resetTo("new");
    flush();
    expect(stack.depth()).toBe(1);
    expect(stack.top()).toBe("new");
    // A range's start picked: its picker goes, the end's comes, in one handler.
    stack.open("from");
    flush();
    stack.back();
    stack.open("to");
    flush();
    expect(stack.depth()).toBe(2);
    expect(stack.top()).toBe("to");
  });

  it("Back focuses the opener once the list renders it, unless the owner focused something else first", () => {
    vi.useFakeTimers();
    const list = document.createElement("div");
    const elsewhere = document.createElement("button");
    document.body.append(list, elsewhere);
    const row = document.createElement("button");
    row.id = "row";
    const stack = createRoot(() => createViewStack<string>());
    stack.attach(list);

    stack.open("file", "#row");
    stack.back();
    stack.settled();
    list.append(row);
    vi.advanceTimersByTime(25);
    expect(document.activeElement).toBe(row);

    row.remove();
    row.blur();
    stack.open("file", "#row");
    stack.back();
    stack.settled();
    elsewhere.focus();
    list.append(row);
    vi.advanceTimersByTime(1000);
    expect(document.activeElement).toBe(elsewhere);
    vi.useRealTimers();
    list.remove();
    elsewhere.remove();
  });
});
