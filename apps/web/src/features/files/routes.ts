export const filesPath = (id: string) => `/c/${encodeURIComponent(id)}/files`;
export const filePath = (id: string, path: string) =>
  `${filesPath(id)}/${path.split("/").map(encodeURIComponent).join("/")}`;
export type FilesRoute =
  | { panel: false }
  | { panel: true; tab: "changes" | "all"; path?: string };
export function parseFilesRoute(location: string): FilesRoute {
  const url = new URL(location, "http://alex.local");
  const match = /^\/c\/[^/]+\/files(?:\/(.*))?$/.exec(url.pathname);
  if (!match) return { panel: false };
  let path: string | undefined;
  try {
    path = match[1]
      ? match[1].split("/").map(decodeURIComponent).join("/")
      : undefined;
  } catch {
    return { panel: false };
  }
  return {
    panel: true,
    tab: url.searchParams.get("tab") === "all" ? "all" : "changes",
    ...(path ? { path } : {}),
  };
}
