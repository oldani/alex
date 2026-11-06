import type { Directory } from "./data";
import { normalizePath, parentPath } from "./paths";

export { normalizePath, parentPath };

const folders: Record<string, string[]> = {
  "/": ["Users", "Applications", "Library", "System", "Volumes"],
  "/Users": ["alex"],
  "~": [
    "Applications",
    "Desktop",
    "Documents",
    "Downloads",
    "Library",
    "Movies",
    "Music",
    "Pictures",
    ".config",
    ".local",
    ".ssh",
  ],
  "~/Documents": ["repos", "Notes", "Work"],
  "~/Documents/repos": [
    "alex",
    "studio",
    "relay-api",
    "notes",
    "website",
    "design-system",
  ],
  "~/Documents/repos/alex": ["apps", "docs", "node_modules", ".git"],
  "~/Documents/repos/alex/apps": ["web", "backend"],
  "~/Documents/repos/studio": ["src", "public", ".git"],
  "~/Documents/repos/relay-api": ["src", "tests", ".git"],
  "~/Desktop": ["Screenshots"],
  "~/Downloads": ["Archives"],
  "~/Library": ["Application Support", "Caches", ".hidden"],
  "~/.config": ["git", "alex"],
};
export function directoryExists(path: string): boolean {
  const normalized = normalizePath(path);
  return (
    normalized in folders ||
    (folders[parentPath(normalized)] ?? []).includes(
      normalized.split("/").at(-1) ?? "",
    )
  );
}
export function readDirectory(path: string): Directory[] {
  const normalized = normalizePath(path);
  if (!directoryExists(normalized))
    throw new Error("Folder not found. Check the path and try again.");
  return (folders[normalized] ?? []).map((name) => ({
    name,
    path: normalizePath(normalized + "/" + name),
  }));
}
