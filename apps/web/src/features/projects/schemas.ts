import {
  arr,
  bool,
  compile,
  nullable,
  num,
  obj,
  oneOf,
  opt,
  str,
  type Static,
} from "@earendil-works/pi-schema";
import type {
  DirectoryListing,
  Equals,
  GitStatus,
  Project,
} from "@alex/protocol";
const project = obj({
  id: str(),
  name: str(),
  path: str(),
  displayPath: str(),
  kind: oneOf(["git", "folder"]),
  missing: bool(),
  lastUsedAt: nullable(num()),
});
const listing = obj({
  path: str(),
  displayPath: str(),
  parent: nullable(str()),
  home: str(),
  entries: arr(
    obj({ name: str(), path: str(), hidden: bool(), isGitRoot: bool() }),
  ),
  truncated: bool(),
});
const git = obj({
  branch: nullable(str()),
  head: str(),
  dirty: bool(),
  ahead: opt(num()),
  behind: opt(num()),
});
true satisfies Equals<Static<typeof project>, Project>;
true satisfies Equals<Static<typeof listing>, DirectoryListing>;
true satisfies Equals<Static<typeof git>, GitStatus>;
export const projectValidator = compile(project);
export const projectsValidator = compile(arr(project));
export const listingValidator = compile(listing);
export const gitValidator = compile(git);
