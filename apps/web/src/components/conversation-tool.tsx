import { lazy, Suspense, useState } from "react";
import { patchCounts } from "@/features/files/patch";
const ToolDiff = lazy(() => import("@/features/files/tool-diff"));
import {
  CheckIcon,
  CircleSlashIcon,
  ClockIcon,
  EllipsisIcon,
  XIcon,
} from "lucide-react";
import {
  bool,
  compile,
  num,
  obj,
  opt,
  str,
  arr,
  type Static,
} from "@earendil-works/pi-schema";
import type {
  NestedCall,
  RenderItem,
} from "@/features/conversations/selectors";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { Badge } from "@/components/ui/badge";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
} from "@/components/ui/code-block";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { cn } from "@/lib/utils";
import {
  ArtifactCard,
  artifactOf,
  type ArtifactRef,
} from "@/features/artifacts/artifact-card";

type ToolItem = Extract<RenderItem, { kind: "toolCall" }>;
type ToolProps = { item: ToolItem; expanded: boolean };
const detailsSchema = obj(
  {
    patch: opt(str()),
    firstChangedLine: opt(num()),
    fullOutputPath: opt(str()),
    structuredOutput: opt(
      obj({
        output: str(),
        exitCode: num(),
        truncated: bool(),
        fullOutputPath: opt(str()),
      }),
    ),
  },
  { open: true },
);
const details = compile(detailsSchema);
const diagnostics = compile(
  obj({
    diagnostics: arr(obj({ code: str(), message: str(), severity: str() })),
  }),
);
function parsedDetails(value: unknown): Static<typeof detailsSchema> {
  return details.check(value) ? value : {};
}
export function ImageThumbnail({
  data,
  mimeType,
}: {
  data: string;
  mimeType: string;
}) {
  if (
    ![
      "image/png",
      "image/jpeg",
      "image/gif",
      "image/webp",
      "image/bmp",
    ].includes(mimeType)
  )
    return <span>Image preview unavailable</span>;
  return (
    <img
      src={`data:${mimeType};base64,${data}`}
      alt="Conversation attachment"
      loading="lazy"
      className="my-2 max-h-64 max-w-full rounded-md border object-contain"
    />
  );
}
function toolProgress({ slot, result }: ToolItem) {
  if (result || !slot || slot.status === "done") return undefined;
  return slot.status === "sleeping" || slot.status === "waiting"
    ? "waiting"
    : "running";
}
const nestedStatus = {
  running: "running",
  waiting: "pending",
  error: "error",
  cancelled: "pending",
} as const;
function duration(ms: number) {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}
const nestedIcons = {
  running: EllipsisIcon,
  waiting: ClockIcon,
  ok: CheckIcon,
  error: XIcon,
  cancelled: CircleSlashIcon,
};
const CODE_PREVIEW_LINES = 10;
const CALL_PREVIEW_COUNT = 8;
const OUTPUT_PREVIEW_LINES = 5;
const SCRIPT_HEADER =
  /^Script (completed|failed)\nWall time [\d.]+ seconds\nOutput:\n$/;

/** The tool calls a codemode script made, in call order. */
function NestedCalls({
  calls,
  expanded,
}: {
  calls: NestedCall[];
  expanded: boolean;
}) {
  const shown = expanded ? calls : calls.slice(-CALL_PREVIEW_COUNT);
  const hidden = calls.length - shown.length;
  return (
    <ol aria-label="Script tool calls" className="flex flex-col gap-1">
      {hidden > 0 && (
        <li className="text-sm text-muted-foreground">
          {hidden} earlier calls
        </li>
      )}
      {shown.map((call) => {
        const Icon = nestedIcons[call.status];
        return (
          <li key={call.key} className="min-w-0">
            <TraceLine
              className="text-base"
              {...(call.status === "ok"
                ? {}
                : { status: nestedStatus[call.status] })}
            >
              <TraceIcon className="size-4.5">
                <Icon className="size-4.5" />
              </TraceIcon>
              <TraceTitle title={`${call.name} ${call.args}`}>
                {call.status !== "waiting" && (
                  <span className="sr-only">{call.status}: </span>
                )}
                {call.name}{" "}
                {expanded || call.args.length <= 80
                  ? call.args
                  : `${call.args.slice(0, 77)}…`}
              </TraceTitle>
              <TraceDescription>
                {call.status === "cancelled"
                  ? "cancelled"
                  : call.status === "waiting"
                    ? "Waiting…"
                    : call.durationMs !== undefined
                      ? duration(call.durationMs)
                      : null}
              </TraceDescription>
            </TraceLine>
            {expanded && call.error && (
              <CodeBlock variant="destructive" className="mt-1">
                <CodeBlockContent wrap className="max-h-64">
                  {call.error}
                </CodeBlockContent>
              </CodeBlock>
            )}
            {expanded && call.status === "running" && call.output && (
              <CodeBlock className="mt-1">
                <CodeBlockContent wrap className="max-h-64">
                  {call.output}
                </CodeBlockContent>
              </CodeBlock>
            )}
          </li>
        );
      })}
    </ol>
  );
}
function Script({ code, expanded }: { code: string; expanded: boolean }) {
  const preview = expanded
    ? code
    : code.split("\n").slice(0, CODE_PREVIEW_LINES).join("\n");
  const lines = useHighlightedCode(preview);
  return (
    <CodeBlock>
      <CodeBlockContent
        wrap
        className={cn(
          "max-h-96",
          !expanded && "max-h-[calc(10lh+1rem)] overflow-hidden",
        )}
      >
        {lines.map((line, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- source lines retain their position while streaming.
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function isArtifactWrite(name: string) {
  return name === "artifact_write" || name === "artifact_edit";
}

function CodemodeTool({ item, expanded }: ToolProps) {
  const error = item.result?.isError ?? false;
  const [open, setOpen] = useState(expanded || error);
  const progress = toolProgress(item);
  const calls = item.nested ?? [];
  const failed = calls.filter((call) => call.status === "error").length;
  // The script's writes and edits, each shown as the version it wrote.
  const artifacts = calls.flatMap((call) => {
    const artifact = isArtifactWrite(call.name) && artifactOf(call.details);
    return artifact && !artifact.deleted ? [artifact] : [];
  });
  const code =
    typeof item.call.arguments.code === "string"
      ? item.call.arguments.code
      : "";
  const content = item.result?.content ?? [];
  const output = content
    .flatMap((part, index) =>
      part.type === "text" &&
      !part.text.startsWith("<harness>") &&
      !(index === 0 && SCRIPT_HEADER.test(part.text))
        ? [part.text]
        : [],
    )
    .join("\n");
  const info = parsedDetails(item.result?.details);
  const notes = diagnostics.check(item.data)
    ? item.data.diagnostics
    : (item.slot?.diagnostics ?? []);
  const title = `codemode${calls.length ? ` · ${calls.length} tool ${calls.length === 1 ? "call" : "calls"}` : ""}`;
  function body(expanded: boolean) {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        {code && <Script code={code} expanded={expanded} />}
        {calls.length > 0 && <NestedCalls calls={calls} expanded={expanded} />}
        {artifacts.map((artifact) => (
          <ArtifactCard
            key={`${artifact.id}:${artifact.version}`}
            artifact={artifact}
          />
        ))}
        {output && (
          <CodeBlock variant={error ? "destructive" : "default"}>
            <CodeBlockContent
              wrap
              className={cn(
                "max-h-96",
                !expanded && "max-h-[calc(5lh+1rem)] overflow-hidden",
              )}
            >
              {expanded
                ? output
                : output.split("\n").slice(0, OUTPUT_PREVIEW_LINES).join("\n")}
            </CodeBlockContent>
          </CodeBlock>
        )}
        {info.fullOutputPath && (
          <p className="break-all text-sm">
            Full output: {info.fullOutputPath}
          </p>
        )}
        {content
          .filter((part) => part.type === "image")
          .map((part) => (
            <ImageThumbnail
              key={part.data}
              data={part.data}
              mimeType={part.mimeType}
            />
          ))}
        {notes.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm">
            {notes.map((note) => (
              <li
                key={`${note.code}:${note.message}`}
                className={cn(note.severity === "error" && "text-destructive")}
              >
                {note.message}
              </li>
            ))}
          </ul>
        )}
        {!item.result && !progress && (
          <p className="text-sm">
            {item.slot?.status === "done"
              ? "Tool ended without a result"
              : "Waiting for tool result…"}
          </p>
        )}
      </div>
    );
  }
  return (
    <Trace>
      <TraceCollapsible open={open} onOpenChange={setOpen}>
        <TraceCollapsibleTrigger
          aria-label={`${open ? "Collapse" : "Expand"} ${title} details`}
        >
          <TraceLine
            className="text-base"
            {...(error || failed
              ? { status: "error" }
              : progress
                ? { status: progress === "waiting" ? "pending" : "running" }
                : {})}
          >
            <TraceTitle>{title}</TraceTitle>
            {failed > 0 && (
              <TraceDescription>
                <Badge variant="destructive">{failed} failed</Badge>
              </TraceDescription>
            )}
            {progress ? (
              <TraceDescription>
                {progress === "waiting" ? "Waiting…" : "Running…"}
              </TraceDescription>
            ) : (
              item.result?.durationMs !== undefined && (
                <TraceDescription>
                  Took {duration(item.result.durationMs)}
                </TraceDescription>
              )
            )}
          </TraceLine>
        </TraceCollapsibleTrigger>
        {!open && (
          <div className="mt-2 min-w-0 border-l pl-3.75">{body(false)}</div>
        )}
        <TraceCollapsibleContent>{open && body(true)}</TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function writtenArtifact(item: ToolItem) {
  if (!isArtifactWrite(item.call.name)) return undefined;
  if (item.result?.isError) return undefined;
  return artifactOf(item.result?.details ?? item.slot?.details);
}
function ArtifactTool({ artifact }: { artifact: ArtifactRef }) {
  return (
    <Trace>
      <TraceLine className="text-base">
        <TraceTitle>
          artifact · {artifact.title} v{artifact.version}
        </TraceTitle>
      </TraceLine>
      <ArtifactCard artifact={artifact} />
    </Trace>
  );
}

export function ConversationTool(props: ToolProps) {
  if (props.item.call.name === "codemode")
    return (
      <CodemodeTool
        key={`${props.expanded}:${props.item.result?.isError ?? false}`}
        {...props}
      />
    );
  const artifact = writtenArtifact(props.item);
  return artifact ? (
    <ArtifactTool artifact={artifact} />
  ) : (
    <StandardTool {...props} />
  );
}

function StandardTool({ item, expanded }: ToolProps) {
  const progress = toolProgress(item);
  const active = progress !== undefined;
  const error = item.result?.isError ?? false;
  const info = parsedDetails(item.result?.details ?? item.slot?.details);
  const notes = diagnostics.check(item.data)
    ? item.data.diagnostics
    : (item.slot?.diagnostics ?? []);
  const output =
    item.result?.content
      .flatMap((part) =>
        part.type === "text" && !part.text.startsWith("<harness>")
          ? [part.text]
          : [],
      )
      .join("\n") ??
    item.slot?.output ??
    "";
  const args = item.call.arguments;
  const path = typeof args.path === "string" ? args.path : "";
  const command = typeof args.command === "string" ? args.command : "";
  const content = typeof args.content === "string" ? args.content : "";
  const counts = info.patch ? patchCounts(info.patch) : undefined;
  const title =
    item.call.name === "bash"
      ? `$ ${command}`
      : `${item.call.name}${path ? ` · ${path}` : ""}${counts ? ` +${counts.additions} −${counts.deletions}` : ""}`;
  return (
    <Trace>
      {/* Re-keyed so a new default (expand all, finished, failed) overrides the local choice. */}
      <TraceCollapsible
        key={`${expanded}:${active}:${error}`}
        defaultOpen={expanded || active || error}
      >
        <TraceCollapsibleTrigger>
          <TraceLine
            className="text-base"
            {...(error
              ? { status: "error" }
              : progress
                ? { status: progress === "waiting" ? "pending" : "running" }
                : {})}
          >
            <TraceTitle>{title}</TraceTitle>
            {progress === "waiting" && (
              <TraceDescription>Waiting…</TraceDescription>
            )}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          {item.call.name === "read" && (
            <p className="mb-2 text-sm">
              {path}
              {typeof args.offset === "number" && ` · from line ${args.offset}`}
              {typeof args.limit === "number" &&
                ` · ${args.limit} lines requested`}
              {output && ` · ${output.split("\n").length} lines returned`}
            </p>
          )}
          {item.call.name === "edit" && info.patch && !active ? (
            <Suspense fallback={<p>Loading diff…</p>}>
              <ToolDiff kind="patch" patch={info.patch} />
            </Suspense>
          ) : item.call.name === "write" && !active ? (
            <Suspense fallback={<p>Loading file…</p>}>
              <ToolDiff kind="file" path={path} content={content} />
            </Suspense>
          ) : (
            item.call.name !== "bash" &&
            item.call.name !== "read" && (
              <CodeBlock>
                <CodeBlockContent wrap className="max-h-96">
                  {JSON.stringify(args, null, 2)}
                </CodeBlockContent>
              </CodeBlock>
            )
          )}
          {item.nested && <NestedCalls calls={item.nested} expanded />}
          {output && (
            <CodeBlock variant={error ? "destructive" : "default"}>
              <CodeBlockContent wrap className="max-h-96">
                {output}
              </CodeBlockContent>
            </CodeBlock>
          )}
          {info.structuredOutput && (
            <div className="mt-2 flex flex-wrap gap-2">
              {info.structuredOutput.exitCode !== 0 && (
                <Badge variant="destructive">
                  Exit {info.structuredOutput.exitCode}
                </Badge>
              )}
              {info.structuredOutput.truncated && (
                <span className="text-sm">
                  Output truncated
                  {info.structuredOutput.fullOutputPath &&
                    ` · Full output: ${info.structuredOutput.fullOutputPath}`}
                </span>
              )}
            </div>
          )}
          {item.result?.content
            .filter((part) => part.type === "image")
            .map((part) => (
              <ImageThumbnail
                key={part.data}
                data={part.data}
                mimeType={part.mimeType}
              />
            ))}
          {notes.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1 text-sm">
              {notes.map((note) => (
                <li
                  key={`${note.code}:${note.message}`}
                  className={
                    note.severity === "error" ? "text-destructive" : ""
                  }
                >
                  {note.message}
                </li>
              ))}
            </ul>
          )}
          {!output && !item.result && progress !== "waiting" && (
            <p className="text-sm">
              {active
                ? "Running…"
                : item.slot?.status === "done"
                  ? "Tool ended without a result"
                  : "Waiting for tool result…"}
            </p>
          )}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
