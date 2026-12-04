import { describe, expect, test } from "vitest";
import { folderInput, splitPath, visibleEntries } from "./folder-path";

const entry = (name: string, hidden = false) => ({
  name,
  path: `/home/me/${name}`,
  hidden,
  isGitRoot: false,
});

describe("folder paths", () => {
  test("split into the folder and the filter", () => {
    expect(splitPath("~/")).toEqual({ dir: "~", query: "" });
    expect(splitPath("~/Documents/re")).toEqual({
      dir: "~/Documents",
      query: "re",
    });
    expect(splitPath("~/Documents/")).toEqual({
      dir: "~/Documents",
      query: "",
    });
    expect(splitPath("/")).toEqual({ dir: "/", query: "" });
    expect(splitPath("/Users/me/co")).toEqual({
      dir: "/Users/me",
      query: "co",
    });
  });

  test("filter by prefix, and show hidden folders only for a dot", () => {
    const entries = [entry("code"), entry("Documents"), entry(".config", true)];
    expect(visibleEntries(entries, "").map((e) => e.name)).toEqual([
      "code",
      "Documents",
    ]);
    expect(visibleEntries(entries, "do").map((e) => e.name)).toEqual([
      "Documents",
    ]);
    expect(visibleEntries(entries, ".c").map((e) => e.name)).toEqual([
      ".config",
    ]);
  });

  test("write folders under home with a tilde", () => {
    expect(folderInput("/home/me", "/home/me")).toBe("~/");
    expect(folderInput("/home/me/code", "/home/me")).toBe("~/code/");
    expect(folderInput("/opt", "/home/me")).toBe("/opt/");
  });
});
