import { getSingularPatch } from "@pierre/diffs";
import { Check, CircleSlash, Clock, Ellipsis, X } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { createMemo, For, Match, Show, Switch } from "solid-js";
import { CopyButton } from "@/components/conversation/copy-button";
import { CodeDiff } from "@/components/pierre/code-diff";
import { CodeFile } from "@/components/pierre/code-file";
import { Badge } from "@/components/ui/badge";
import { SectionLabel } from "@/components/ui/section-label";
import { Spinner } from "@/components/ui/spinner";
import {
  duration,
  nestedLabel,
  SHOWN_IMAGES,
  toolInfo,
  type ToolInfo,
} from "@/state/tool-info";
import type { NestedCall, ToolItem } from "@/state/transcript";

function Block(props: { label: string; copy?: string; children: JSX.Element }) {
  return (
    <section class="flex min-w-0 flex-col gap-1.5">
      <div class="flex h-6 items-center gap-2">
        <SectionLabel>{props.label}</SectionLabel>
        <span class="flex-1" />
        <Show when={props.copy}>
          {(text) => (
            <CopyButton
              text={text()}
              label={`Copy ${props.label.toLowerCase()}`}
            />
          )}
        </Show>
      </div>
      {props.children}
    </section>
  );
}

/** Machine text on the code surface. Preserve whitespace when wrapping. */
export function CodeText(props: {
  text: string;
  tone?: "error";
  wrap?: boolean;
}) {
  return (
    <pre
      class={[
        "rounded-2xl bg-code p-3 font-mono text-xs/5",
        props.wrap ? "wrap-anywhere whitespace-pre-wrap" : "overflow-x-auto",
        props.tone === "error" ? "text-destructive" : "text-subtle-foreground",
      ]}
    >
      {props.text}
    </pre>
  );
}

const nestedIcons = {
  running: Ellipsis,
  waiting: Clock,
  ok: Check,
  error: X,
  cancelled: CircleSlash,
} as const;

function NestedCalls(props: { calls: readonly NestedCall[] }) {
  return (
    <ol aria-label="Script tool calls" class="flex flex-col gap-1">
      <For each={props.calls} keyed={(call) => call.key}>
        {(call) => (
          <li class="flex min-w-0 flex-col gap-1">
            <div class="flex h-7 min-w-0 items-center gap-2 px-1 text-sm">
              <Switch>
                <Match when={call().status === "running"}>
                  <Spinner />
                </Match>
                <Match when={call().status === "error"}>
                  <X aria-hidden="true" class="shrink-0 text-destructive" />
                </Match>
                <Match when={true}>
                  {(() => {
                    const Icon = nestedIcons[call().status];
                    return (
                      <Icon
                        aria-hidden="true"
                        class="shrink-0 text-muted-foreground"
                      />
                    );
                  })()}
                </Match>
              </Switch>
              <span class="sr-only">{call().status}: </span>
              <span class="shrink-0 font-medium text-foreground">
                {call().name}
              </span>
              <span
                class="min-w-0 flex-1 truncate font-mono text-xs text-subtle-foreground"
                title={call().args}
              >
                {call().args}
              </span>
              <span class="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                {nestedLabel(call())}
              </span>
            </div>
            <Show when={call().error}>
              {(error) => <CodeText text={error()} tone="error" wrap />}
            </Show>
            <Show when={call().status === "running" && call().output}>
              {(output) => <CodeText text={output()} wrap />}
            </Show>
          </li>
        )}
      </For>
    </ol>
  );
}

function Patch(props: { patch: string; path: string }) {
  const parsed = createMemo(() => {
    try {
      return getSingularPatch(props.patch);
    } catch {
      return undefined;
    }
  });
  return (
    <Show when={parsed()} fallback={<CodeText text={props.patch} />}>
      {(diff) => (
        <div class="overflow-hidden rounded-2xl">
          <CodeDiff fileDiff={diff()} label={`Changes to ${props.path}`} />
        </div>
      )}
    </Show>
  );
}

function Status(props: { info: ToolInfo }) {
  return (
    <p class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <Switch>
        <Match when={props.info.status === "running"}>
          <Spinner />
          Running…
        </Match>
        <Match when={props.info.status === "waiting"}>
          <Clock aria-hidden="true" />
          Waiting…
        </Match>
        <Match when={props.info.status === "error"}>
          <X aria-hidden="true" class="text-destructive" />
          <span class="text-destructive">Failed</span>
        </Match>
        <Match when={true}>
          <Check aria-hidden="true" class="text-link" />
          Done
        </Match>
      </Switch>
      <Show when={props.info.durationMs !== undefined}>
        <span class="font-mono tabular-nums">
          · {duration(props.info.durationMs ?? 0)}
        </span>
      </Show>
      <Show
        when={props.info.exitCode !== undefined && props.info.exitCode !== 0}
      >
        <Badge>Exit {props.info.exitCode}</Badge>
      </Show>
      <Show when={props.info.failedCalls}>
        <Badge>{props.info.failedCalls} failed</Badge>
      </Show>
    </p>
  );
}

/** Everything about one tool call: what it was asked, what it did, and what it returned. */
export function ToolDetails(props: { item: ToolItem }) {
  const info = createMemo(() => toolInfo(props.item));
  const args = () => props.item.call.arguments;
  const path = () =>
    typeof args().path === "string" ? (args().path as string) : "";
  const done = () => info().status === "done" || info().status === "error";
  return (
    <div class="flex min-w-0 flex-col gap-4 p-3">
      <Status info={info()} />
      <Switch
        fallback={
          <Block label="Arguments" copy={JSON.stringify(args(), null, 2)}>
            <CodeText text={JSON.stringify(args(), null, 2)} />
          </Block>
        }
      >
        <Match when={info().name === "bash"}>
          <Block label="Command" copy={info().subject}>
            <CodeText text={`$ ${info().subject}`} />
          </Block>
        </Match>
        <Match when={info().name === "read"}>
          <Block label="File" copy={path()}>
            <p class="font-mono text-xs break-all text-subtle-foreground">
              {path()}
              <Show when={typeof args().offset === "number"}>
                {` · from line ${String(args().offset)}`}
              </Show>
              <Show when={typeof args().limit === "number"}>
                {` · ${String(args().limit)} lines asked`}
              </Show>
            </p>
          </Block>
        </Match>
        <Match when={info().name === "edit" && info().patch && done()}>
          <Block label={path() || "Changes"}>
            <Patch patch={info().patch ?? ""} path={path()} />
          </Block>
        </Match>
        <Match when={info().name === "write" && done()}>
          <Block label={path() || "File"} copy={info().content}>
            <div class="overflow-hidden rounded-2xl">
              <CodeFile
                name={path()}
                contents={info().content}
                label={`Written to ${path()}`}
              />
            </div>
          </Block>
        </Match>
        <Match when={info().name === "codemode"}>
          <Show when={info().code}>
            <Block label="Script" copy={info().code}>
              <div class="overflow-hidden rounded-2xl">
                <CodeFile
                  name="script.ts"
                  contents={info().code}
                  label="Script"
                  overflow="wrap"
                />
              </div>
            </Block>
          </Show>
        </Match>
      </Switch>
      <Show when={info().nested.length}>
        <Block label="Tool calls">
          <NestedCalls calls={info().nested} />
        </Block>
      </Show>
      <Show when={info().output}>
        <Block
          label={info().status === "error" ? "Error" : "Output"}
          copy={info().output}
        >
          <CodeText
            text={info().output}
            wrap={info().name === "codemode"}
            {...(info().status === "error" ? { tone: "error" as const } : {})}
          />
        </Block>
      </Show>
      <Show when={info().truncated || info().fullOutputPath}>
        <p class="text-xs text-muted-foreground">
          <Show when={info().truncated}>Output truncated. </Show>
          <Show when={info().fullOutputPath}>
            {(where) => (
              <>
                Full output: <span class="font-mono break-all">{where()}</span>
              </>
            )}
          </Show>
        </p>
      </Show>
      <For each={info().images} keyed={(part) => part.data}>
        {(part) => (
          <Show
            when={SHOWN_IMAGES.has(part().mimeType)}
            fallback={
              <p class="text-xs text-muted-foreground">
                Image preview unavailable
              </p>
            }
          >
            <img
              src={`data:${part().mimeType};base64,${part().data}`}
              alt="Tool result"
              loading="lazy"
              class="max-h-64 max-w-full rounded-2xl object-contain"
            />
          </Show>
        )}
      </For>
      <Show when={info().notes.length}>
        <Block label="Diagnostics">
          <ul class="flex flex-col gap-1 text-xs">
            <For each={info().notes} keyed={(n) => `${n.code}:${n.message}`}>
              {(note) => (
                <li
                  class={
                    note().severity === "error"
                      ? "text-destructive"
                      : "text-subtle-foreground"
                  }
                >
                  {note().message}
                </li>
              )}
            </For>
          </ul>
        </Block>
      </Show>
      <Show when={!props.item.result && info().status === "done"}>
        <p class="text-xs text-muted-foreground">
          {props.item.slot?.status === "done"
            ? "The tool ended without a result."
            : "Waiting for the tool's result…"}
        </p>
      </Show>
    </div>
  );
}
