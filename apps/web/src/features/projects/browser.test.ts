import { describe, expect, it } from "vitest";
import type { DirectoryListing } from "../../../../backend/plugins/projects/contract";
import { browserInput, directoryInput, visibleDirectories } from "./browser";
import { compile, arr } from "@alex/app/v1";
import {
  git,
  listing as listingSchema,
  project,
} from "../../../../backend/plugins/projects/contract";
const gitValidator = compile(git);
const listingValidator = compile(listingSchema);
const projectsValidator = compile(arr(project));
const listing: DirectoryListing = {
  path: "/real/home",
  displayPath: "~",
  home: "/real/home",
  parent: "/real",
  truncated: false,
  entries: [
    { name: "Alpha", path: "/real/home/Alpha", hidden: false, isGitRoot: true },
    {
      name: ".config",
      path: "/real/home/.config",
      hidden: true,
      isGitRoot: false,
    },
  ],
};
describe("real directory browser", () => {
  it("splits typed paths without guessing the backend home", () => {
    expect(browserInput("")).toEqual({ directory: undefined, query: "" });
    expect(browserInput("~/Al")).toEqual({ directory: "~/", query: "Al" });
    expect(browserInput("/Volumes/repo/")).toEqual({
      directory: "/Volumes/repo/",
      query: "",
    });
    expect(directoryInput("/")).toBe("/");
    expect(directoryInput("~")).toBe("~/");
  });
  it("filters locally, case insensitively, and reveals hidden folders on dot", () => {
    expect(visibleDirectories(listing, "").map((row) => row.name)).toEqual([
      "Alpha",
    ]);
    expect(visibleDirectories(listing, "al").map((row) => row.name)).toEqual([
      "Alpha",
    ]);
    expect(visibleDirectories(listing, ".").map((row) => row.name)).toEqual([
      ".config",
    ]);
  });
  it("validates directory, project topic and git responses at the boundary", () => {
    expect(listingValidator.check(listing)).toBe(true);
    expect(listingValidator.check({ ...listing, home: undefined })).toBe(false);
    expect(
      projectsValidator.check([
        {
          id: "1",
          name: "repo",
          path: "/repo",
          displayPath: "/repo",
          kind: "git",
          missing: false,
          lastUsedAt: null,
        },
      ]),
    ).toBe(true);
    expect(projectsValidator.check([{ id: "1", path: "/repo" }])).toBe(false);
    expect(
      gitValidator.check({ branch: null, head: "abcdef0", dirty: true }),
    ).toBe(true);
  });
});
