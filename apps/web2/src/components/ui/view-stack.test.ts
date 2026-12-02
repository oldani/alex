import { createRoot, flush } from "solid-js";
import { describe, expect, it } from "vitest";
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
});
