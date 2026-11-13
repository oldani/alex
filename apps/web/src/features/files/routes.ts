import type { ChangesView } from "@plugins/files/contract";
export const filesPath = (id: string) => `/c/${encodeURIComponent(id)}/files`;
export const filePath = (id: string, path: string, line?: number) =>
  `${filesPath(id)}/${path.split("/").map(encodeURIComponent).join("/")}${line ? `?line=${line}` : ""}`;
export type FilesRoute =
  | { panel: false }
  | {
      panel: true;
      tab: "changes" | "all";
      view: ChangesView;
      path?: string;
      line?: number;
    };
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
  const turn = url.searchParams.get("turn");
  const line = Number(url.searchParams.get("line"));
  return {
    panel: true,
    tab: url.searchParams.get("tab") === "all" ? "all" : "changes",
    view:
      url.searchParams.get("view") === "turn" &&
      turn &&
      /^[1-9][0-9]*$/.test(turn)
        ? { kind: "turn", turn }
        : { kind: "conversation" },
    ...(path ? { path } : {}),
    ...(Number.isSafeInteger(line) && line > 0 ? { line } : {}),
  };
}
export function viewQuery(view: ChangesView) {
  return view.kind === "turn"
    ? `?view=turn&turn=${encodeURIComponent(view.turn)}`
    : "";
}
