import { useState } from "react";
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
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ToolItem = Extract<RenderItem, { kind: "toolCall" }>;
const detailsSchema = obj(
  {
    diff: opt(str()),
    firstChangedLine: opt(num()),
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
const nestedStatus = {
  running: "running",
  error: "error",
  cancelled: "pending",
} as const;
function duration(ms: number) {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}
/** The tool calls a codemode script made, in call order. */
function NestedCalls({ calls }: { calls: NestedCall[] }) {
  return (
    <ol aria-label="Script tool calls" className="mb-2 flex flex-col gap-1">
      {calls.map((call) => (
        <li key={call.key} className="min-w-0">
          <TraceLine
            {...(call.status === "ok"
              ? {}
              : { status: nestedStatus[call.status] })}
          >
            <TraceTitle>
              {call.name} {call.args}
            </TraceTitle>
            <TraceDescription>
              {call.status === "cancelled"
                ? "cancelled"
                : call.durationMs !== undefined
                  ? duration(call.durationMs)
                  : null}
            </TraceDescription>
          </TraceLine>
          {call.error && (
            <p className="mt-1 text-xs text-destructive">{call.error}</p>
          )}
          {call.status === "running" && call.output && (
            <pre className="tool-output mt-1">{call.output}</pre>
          )}
        </li>
      ))}
    </ol>
  );
}
export function ConversationTool({
  item,
  expanded,
}: {
  item: ToolItem;
  expanded: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const running = !!item.slot && item.slot.status !== "done" && !item.result;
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
  const code = typeof args.code === "string" ? args.code : "";
  const calls = item.nested?.length ?? 0;
  const title =
    item.call.name === "bash"
      ? `$ ${command}`
      : item.call.name === "codemode"
        ? `codemode${calls ? ` · ${calls} tool ${calls === 1 ? "call" : "calls"}` : ""}`
        : `${item.call.name}${path ? ` · ${path}` : ""}`;
  return (
    <Trace>
      {/* Re-keyed so a new default (expand all, finished, failed) overrides the local choice. */}
      <TraceCollapsible
        key={`${expanded}:${running}:${error}`}
        defaultOpen={expanded || running || error}
      >
        <TraceCollapsibleTrigger>
          <TraceLine
            {...(error
              ? { status: "error" }
              : running
                ? { status: "running" }
                : {})}
          >
            <TraceTitle>{title}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          {item.call.name === "read" && (
            <p className="mb-2 text-xs">
              {path}
              {typeof args.offset === "number" && ` · from line ${args.offset}`}
              {typeof args.limit === "number" &&
                ` · ${args.limit} lines requested`}
              {output && ` · ${output.split("\n").length} lines returned`}
            </p>
          )}
          {item.call.name === "edit" && info.diff ? (
            <>
              <p className="mb-2 text-xs">
                First changed line: {info.firstChangedLine ?? "—"}
              </p>
              <pre className="tool-output">
                {info.diff
                  .split("\n")
                  .map((text, position) => ({ text, position }))
                  .map((line) => (
                    <span
                      key={line.position}
                      className={cn(
                        "block",
                        line.text.startsWith("+") && "diff-added",
                        line.text.startsWith("-") && "text-destructive",
                      )}
                    >
                      {line.text || " "}
                    </span>
                  ))}
              </pre>
            </>
          ) : item.call.name === "write" ? (
            <>
              <pre className="tool-output">
                {showAll
                  ? content
                  : content.split("\n").slice(0, 20).join("\n")}
              </pre>
              {content.split("\n").length > 20 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowAll((value) => !value)}
                >
                  {showAll ? "Show less" : "Show all"}
                </Button>
              )}
            </>
          ) : item.call.name === "codemode" ? (
            <pre className="tool-output mb-2">{code}</pre>
          ) : (
            item.call.name !== "bash" &&
            item.call.name !== "read" && (
              <pre className="tool-output">{JSON.stringify(args, null, 2)}</pre>
            )
          )}
          {item.nested && <NestedCalls calls={item.nested} />}
          {output && <pre className="tool-output">{output}</pre>}
          {info.structuredOutput && (
            <div className="mt-2 flex flex-wrap gap-2">
              {info.structuredOutput.exitCode !== 0 && (
                <Badge variant="destructive">
                  Exit {info.structuredOutput.exitCode}
                </Badge>
              )}
              {info.structuredOutput.truncated && (
                <span className="text-xs">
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
            <ul className="mt-2 flex flex-col gap-1 text-xs">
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
          {!output && !item.result && (
            <p className="text-xs">
              {running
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
