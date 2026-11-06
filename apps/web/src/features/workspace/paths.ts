// Path helpers shared by the UI and data adapters. `~` is the home folder.
export function normalizePath(path: string): string {
  const expanded = path
    .trim()
    .replace(/^\/Users\/alex(?=\/|$)/, "~")
    .replace(/\/{2,}/g, "/");
  const parts = expanded.split("/").filter(Boolean);
  const result: string[] = [];
  for (const part of parts) {
    if (part === "..") result.pop();
    else if (part !== ".") result.push(part);
  }
  return (expanded.startsWith("/") ? "/" : "") + result.join("/") || "/";
}
export function parentPath(path: string): string {
  const normalized = normalizePath(path);
  return normalized === "~"
    ? "/Users"
    : normalized.slice(0, normalized.lastIndexOf("/")) || "/";
}
