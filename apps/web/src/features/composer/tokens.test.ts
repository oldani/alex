import { expect, it } from "vitest";
import {
  applyFileCompletion,
  atToken,
  parseSlash,
  referenceSegments,
  slashQuery,
} from "./tokens";

it("finds @ references only at token boundaries before the cursor", () => {
  const cases: [string, number, ReturnType<typeof atToken>][] = [
    ["@", 1, { start: 0, query: "", quoted: false }],
    ["look at @src/ma", 15, { start: 8, query: "src/ma", quoted: false }],
    ["line\n@../x", 10, { start: 5, query: "../x", quoted: false }],
    ["me@example.com", 14, undefined],
    ["plain text", 10, undefined],
    ["(see @src", 9, { start: 5, query: "src", quoted: false }],
    ['open @"my dir/no', 16, { start: 5, query: "my dir/no", quoted: true }],
    ['@"my file.ts" ', 14, undefined],
    ["@src/a.ts ", 10, undefined],
    ["看看，@src", 7, { start: 3, query: "src", quoted: false }],
    ["看看@src", 6, undefined],
    ["@src rest", 2, { start: 0, query: "s", quoted: false }],
  ];
  for (const [text, cursor, expected] of cases) {
    expect(atToken(text, cursor), text).toEqual(expected);
  }
});

it("completes files and directories, quoting and positioning the cursor", () => {
  const cases = [
    [
      "fix @ma please",
      7,
      "src/main.ts",
      "file",
      "fix @src/main.ts  please",
      17,
    ],
    ["@sr", 3, "src/", "directory", "@src/", 5],
    ["@my", 3, "my file.ts", "file", '@"my file.ts" ', 14],
    ["@my", 3, "my dir/", "directory", '@"my dir/"', 9],
    ['@"my d"', 6, "my dir/", "directory", '@"my dir/"', 9],
  ] as const;
  for (const [text, cursor, path, kind, completed, end] of cases) {
    const token = atToken(text, cursor);
    if (!token) throw new Error(`No token in ${text}`);
    expect(
      applyFileCompletion(text, cursor, token, { path, kind }),
      text,
    ).toEqual({ text: completed, cursor: end });
  }
});

it("splits references from text without treating email as a reference", () => {
  expect(referenceSegments('read @a.ts and @"b c.md", mail x@y.z')).toEqual([
    { text: "read ", reference: false },
    { text: "@a.ts", reference: true },
    { text: " and ", reference: false },
    { text: '@"b c.md"', reference: true },
    { text: ", mail x@y.z", reference: false },
  ]);
});

it("opens the slash menu only in the first word and parses commands and arguments", () => {
  for (const [text, cursor, query] of [
    ["/mo", 3, "mo"],
    ["/model gpt", 10, undefined],
    ["hi /x", 5, undefined],
  ] as const)
    expect(slashQuery(text, cursor), text).toBe(query);
  for (const [text, command] of [
    ["/rename  New title ", { name: "rename", args: "New title" }],
    ["/skill:review\nsrc/a.ts", { name: "skill:review", args: "src/a.ts" }],
    ["/", undefined],
  ] as const)
    expect(parseSlash(text), text).toEqual(command);
});
