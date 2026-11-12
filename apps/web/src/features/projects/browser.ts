import type { DirectoryListing } from "../../../../backend/plugins/projects/contract";
/** Splits a path for server navigation without inventing a local home directory. */
export function browserInput(path: string) {
  if (!path) return { directory: undefined, query: "" };
  if (path === "~") return { directory: "~", query: "" };
  const slash = path.lastIndexOf("/");
  return {
    directory: slash < 0 ? undefined : path.slice(0, slash + 1),
    query: path.slice(slash + 1),
  };
}
export function visibleDirectories(
  listing: DirectoryListing | undefined,
  query: string,
) {
  return (
    listing?.entries.filter(
      (entry) =>
        (!entry.hidden || query.includes(".")) &&
        entry.name.toLowerCase().startsWith(query.toLowerCase()),
    ) ?? []
  );
}
export const directoryInput = (path: string) =>
  path.endsWith("/") ? path : `${path}/`;
