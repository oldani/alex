import { describe, expect, it } from "vitest";
import {
  applyFileCompletion,
  atToken,
  parseSlash,
  referenceSegments,
  slashQuery,
} from "./tokens";

const at = (text: string) => atToken(text, text.length);

describe("atToken", () => {
  it("finds a reference at a word start", () => {
    expect(at("@")).toEqual({ start: 0, query: "", quoted: false });
    expect(at("look at @src/ma")).toEqual({
      start: 8,
      query: "src/ma",
      quoted: false,
    });
    expect(at("line\n@../x")).toEqual({
      start: 5,
      query: "../x",
      quoted: false,
    });
  });
  it("ignores @ inside a word, such as an email address", () => {
    expect(at("me@example.com")).toBeUndefined();
    expect(at("plain text")).toBeUndefined();
  });
  it("accepts opening wrappers before the reference", () => {
    expect(at("(see @src")).toEqual({ start: 5, query: "src", quoted: false });
  });
  it("reads a quoted reference with spaces", () => {
    expect(at('open @"my dir/no')).toEqual({
      start: 5,
      query: "my dir/no",
      quoted: true,
    });
  });
  it("is done once the quote closes or a space follows", () => {
    expect(at('@"my file.ts" ')).toBeUndefined();
    expect(at("@src/a.ts ")).toBeUndefined();
  });
  it("splits on CJK punctuation but not CJK letters", () => {
    expect(at("看看，@src")).toEqual({ start: 3, query: "src", quoted: false });
    expect(at("看看@src")).toBeUndefined();
  });
  it("uses only the text before the cursor", () => {
    expect(atToken("@src rest", 2)).toEqual({
      start: 0,
      query: "s",
      quoted: false,
    });
  });
});

describe("applyFileCompletion", () => {
  it("inserts a file with a trailing space", () => {
    const text = "fix @ma please";
    const token = atToken(text, 7);
    expect(token).toBeDefined();
    if (!token) return;
    expect(
      applyFileCompletion("fix @ma please", 7, token, {
        path: "src/main.ts",
        kind: "file",
      }),
    ).toEqual({ text: "fix @src/main.ts  please", cursor: 17 });
  });
  it("keeps completing inside a directory", () => {
    const token = at("@sr");
    if (!token) throw new Error("no token");
    expect(
      applyFileCompletion("@sr", 3, token, { path: "src/", kind: "directory" }),
    ).toEqual({ text: "@src/", cursor: 5 });
  });
  it("quotes paths with spaces and leaves the cursor inside a quoted directory", () => {
    const token = at("@my");
    if (!token) throw new Error("no token");
    expect(
      applyFileCompletion("@my", 3, token, {
        path: "my file.ts",
        kind: "file",
      }),
    ).toEqual({ text: '@"my file.ts" ', cursor: 14 });
    expect(
      applyFileCompletion("@my", 3, token, {
        path: "my dir/",
        kind: "directory",
      }),
    ).toEqual({ text: '@"my dir/"', cursor: 9 });
  });
  it("reuses a closing quote already after the cursor", () => {
    const text = '@"my d"';
    const token = atToken(text, 6);
    if (!token) throw new Error("no token");
    expect(
      applyFileCompletion(text, 6, token, {
        path: "my dir/",
        kind: "directory",
      }),
    ).toEqual({ text: '@"my dir/"', cursor: 9 });
  });
});

describe("referenceSegments", () => {
  it("splits references from text", () => {
    expect(referenceSegments('read @a.ts and @"b c.md", mail x@y.z')).toEqual([
      { text: "read ", reference: false },
      { text: "@a.ts", reference: true },
      { text: " and ", reference: false },
      { text: '@"b c.md"', reference: true },
      { text: ", mail x@y.z", reference: false },
    ]);
  });
});

describe("slash commands", () => {
  it("opens the menu only while typing the first word", () => {
    expect(slashQuery("/mo", 3)).toBe("mo");
    expect(slashQuery("/model gpt", 10)).toBeUndefined();
    expect(slashQuery("hi /x", 5)).toBeUndefined();
  });
  it("parses the name and arguments", () => {
    expect(parseSlash("/rename  New title ")).toEqual({
      name: "rename",
      args: "New title",
    });
    expect(parseSlash("/skill:review\nsrc/a.ts")).toEqual({
      name: "skill:review",
      args: "src/a.ts",
    });
    expect(parseSlash("/")).toBeUndefined();
  });
});
