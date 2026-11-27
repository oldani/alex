import type { DirectoryEntry } from "@plugins/projects/contract";

/** `~/Documents/re` → the folder `~/Documents` and the filter `re`; `~/` is the home folder. */
export function splitPath(input: string): { dir: string; query: string } {
  const text = input.trim();
  if (!text || text === "~" || text === "~/") return { dir: "~", query: "" };
  const slash = text.lastIndexOf("/");
  if (slash < 0) return { dir: "~", query: text };
  return { dir: text.slice(0, slash) || "/", query: text.slice(slash + 1) };
}

/** The entries the filter keeps, by prefix; hidden folders only once the filter has a dot. */
export function visibleEntries(
  entries: readonly DirectoryEntry[],
  query: string,
): DirectoryEntry[] {
  const lower = query.toLowerCase();
  return entries.filter(
    (entry) =>
      (!entry.hidden || query.includes(".")) &&
      entry.name.toLowerCase().startsWith(lower),
  );
}

/** A folder as the path field writes it: under the home folder with `~`, and a trailing slash. */
export function folderInput(path: string, home: string): string {
  const tilde =
    path === home
      ? "~"
      : path.startsWith(`${home}/`)
        ? `~${path.slice(home.length)}`
        : path;
  return tilde.endsWith("/") ? tilde : `${tilde}/`;
}
