import {
  arr,
  bool,
  compile,
  num,
  obj,
  opt,
  str,
} from "@earendil-works/pi-schema";
import {
  artifactDetails,
  type ArtifactDetails,
} from "@plugins/artifacts/contract";
import type { Diagnostic } from "@/data/conversation-view";
import { toolProgress, type NestedCall, type ToolItem } from "./transcript";

const details = compile(
  obj(
    {
      patch: opt(str()),
      fullOutputPath: opt(str()),
      structuredOutput: opt(
        obj(
          {
            output: str(),
            exitCode: num(),
            truncated: bool(),
            fullOutputPath: opt(str()),
          },
          { open: true },
        ),
      ),
    },
    { open: true },
  ),
);
const diagnostics = compile(
  obj(
    {
      diagnostics: arr(
        obj(
          {
            code: str(),
            message: str(),
            severity: str(),
          },
          { open: true },
        ),
      ),
    },
    { open: true },
  ),
);

export type ToolStatus = "running" | "waiting" | "error" | "done";

export const ARTIFACT_WRITES = new Set(["artifact_write", "artifact_edit"]);

const SCRIPT_HEADER =
  /^Script (completed|failed)\nWall time [\d.]+ seconds\nOutput:\n$/;

/** `+3 −1` for a unified patch's added and removed lines. */
export function patchCounts(patch: string) {
  let additions = 0;
  let deletions = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) additions++;
    else if (line.startsWith("-")) deletions++;
  }
  return { additions, deletions };
}

export const duration = (ms: number) =>
  ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;

const str_ = (value: unknown) => (typeof value === "string" ? value : "");

/** What the transcript's line and the Activity panel say about one tool call. */
export function toolInfo(item: ToolItem) {
  const args = item.call.arguments;
  const info = details.check(item.result?.details ?? item.slot?.details)
    ? ((item.result?.details ?? item.slot?.details) as {
        patch?: string;
        fullOutputPath?: string;
        structuredOutput?: {
          output: string;
          exitCode: number;
          truncated: boolean;
          fullOutputPath?: string;
        };
      })
    : {};
  const progress = toolProgress(item);
  const nested = item.nested ?? [];
  const failedCalls = nested.filter((call) => call.status === "error").length;
  const status: ToolStatus =
    progress !== "done"
      ? progress
      : item.result?.isError || failedCalls
        ? "error"
        : "done";
  const path = str_(args.path);
  const command = str_(args.command);
  const counts = info.patch ? patchCounts(info.patch) : undefined;
  const name = item.call.name;
  const subject =
    name === "bash"
      ? command
      : name === "codemode"
        ? nested.length
          ? `${nested.length} tool ${nested.length === 1 ? "call" : "calls"}`
          : ""
        : path || argsPreview(args);
  const output = (item.result?.content ?? [])
    .flatMap((part, index) =>
      part.type === "text" &&
      !part.text.startsWith("<harness>") &&
      !(name === "codemode" && index === 0 && SCRIPT_HEADER.test(part.text))
        ? [part.text]
        : [],
    )
    .join("\n");
  const notes: readonly Pick<Diagnostic, "code" | "message" | "severity">[] =
    diagnostics.check(item.data)
      ? (item.data.diagnostics as Diagnostic[])
      : (item.slot?.diagnostics ?? []);
  return {
    name,
    subject,
    /** Paths, commands and arguments read as machine values. */
    mono: name === "bash" || !!path || name !== "codemode",
    status,
    counts,
    failedCalls,
    durationMs: item.result?.durationMs,
    output: output || (item.result ? "" : (item.slot?.output ?? "")),
    images: (item.result?.content ?? []).flatMap((part) =>
      part.type === "image" ? [part] : [],
    ),
    notes,
    patch: info.patch,
    fullOutputPath:
      info.fullOutputPath ?? info.structuredOutput?.fullOutputPath,
    exitCode: info.structuredOutput?.exitCode,
    truncated: info.structuredOutput?.truncated ?? false,
    code: name === "codemode" ? str_(args.code) : "",
    content: name === "write" ? str_(args.content) : "",
    nested,
  };
}
export type ToolInfo = ReturnType<typeof toolInfo>;

function argsPreview(args: Record<string, unknown>) {
  const text = JSON.stringify(args);
  if (!text || text === "{}") return "";
  return text.length > 120 ? `${text.slice(0, 119)}…` : text;
}

export const nestedLabel = (call: NestedCall) =>
  call.status === "cancelled"
    ? "Cancelled"
    : call.status === "waiting"
      ? "Waiting…"
      : call.durationMs !== undefined
        ? duration(call.durationMs)
        : "";

/** The images the page may show: what browsers render without plugins. */
export const SHOWN_IMAGES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/bmp",
]);

export type ArtifactRef = ArtifactDetails["artifact"];
const artifactCheck = compile(artifactDetails);
/** The artifact version a tool result's `details` name, if any. */
export const artifactOf = (value: unknown): ArtifactRef | undefined =>
  artifactCheck.check(value) ? value.artifact : undefined;

/** The versions a call wrote: its own (an artifact tool), or its script's (codemode), skipping deletes. */
export function writtenArtifacts(item: ToolItem): ArtifactRef[] {
  if (ARTIFACT_WRITES.has(item.call.name)) {
    if (item.result?.isError) return [];
    const artifact = artifactOf(item.result?.details ?? item.slot?.details);
    return artifact && !artifact.deleted ? [artifact] : [];
  }
  return (item.nested ?? []).flatMap((call) => {
    const artifact = ARTIFACT_WRITES.has(call.name)
      ? artifactOf(call.details)
      : undefined;
    return artifact && !artifact.deleted ? [artifact] : [];
  });
}
