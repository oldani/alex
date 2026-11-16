const base = (id: string) => `/c/${encodeURIComponent(id)}`;
const encoded = (path?: string) =>
  path ? `/${path.split("/").map(encodeURIComponent).join("/")}` : "";
export const filesPath = (id: string, path?: string) =>
  `${base(id)}/files${encoded(path)}`;
export const changesPath = (id: string, path?: string) =>
  `${base(id)}/changes${encoded(path)}`;
export const commitPath = (id: string, hash: string, path?: string) =>
  `${base(id)}/commits/${hash}${encoded(path)}`;
export type PanelRoute =
  | { panel: false }
  | { panel: true; view: "files"; path?: string }
  | { panel: true; view: "changes"; path?: string }
  | { panel: true; view: "commit"; hash: string; path?: string };
export type OpenPanelRoute = Extract<PanelRoute, { panel: true }>;
export function parsePanelRoute(location: string): PanelRoute {
  const url = new URL(location, "http://alex.local");
  const match = /^\/c\/[^/]+\/(files|changes|commits)(?:\/(.*))?$/.exec(
    url.pathname,
  );
  if (!match) return { panel: false };
  let segments: string[];
  try {
    segments = match[2] ? match[2].split("/").map(decodeURIComponent) : [];
  } catch {
    return { panel: false };
  }
  const at = (rest: string[]) => (rest.length ? { path: rest.join("/") } : {});
  if (match[1] === "files")
    return { panel: true, view: "files", ...at(segments) };
  if (match[1] === "changes")
    return { panel: true, view: "changes", ...at(segments) };
  const [hash, ...rest] = segments;
  if (!hash || !/^[0-9a-f]{7,64}$/.test(hash)) return { panel: false };
  return { panel: true, view: "commit", hash, ...at(rest) };
}
