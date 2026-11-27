import { createMemo, For, Loading, Show, useContext } from "solid-js";
import { UnstyledButton } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/section-label";
import { ViewPage } from "@/components/ui/view-stack";
import { age } from "@/lib/time";
import { AppStateContext } from "@/state/app-state";
import { Note } from "./diff-view";
import {
  fileName,
  folderOf,
  PanelContext,
  statusColor,
  statusLetter,
} from "./panel-context";

/** A commit: its subject, author, age and body, then the files it changed. */
export function CommitView(props: { hash: string; short: string }) {
  const panel = useContext(PanelContext);
  const state = useContext(AppStateContext);
  const detail = createMemo(() =>
    panel.cached(`${panel.project}:commit:${props.hash}`, () =>
      panel.files.commit(props.hash),
    ),
  );
  const subject = () => detail().message.split("\n")[0] ?? "";
  const body = () => detail().message.split("\n").slice(1).join("\n").trim();
  return (
    <ViewPage title={`Commit ${props.short}`}>
      <div
        data-view-scroll
        class="min-h-0 flex-1 overflow-auto overscroll-contain"
      >
        <Loading fallback={<Note>Loading…</Note>}>
          <div class="border-b border-border px-3.5 py-3">
            <h3 class="text-sm font-semibold">{subject()}</h3>
            <p class="mt-1 text-xs text-subtle-foreground">
              {detail().author} ·{" "}
              <span class="font-mono tabular-nums">
                {age(detail().time, state.now())}
              </span>{" "}
              · <span class="font-mono">{props.short}</span>
            </p>
            <Show when={body()}>
              <p class="mt-2.5 text-xs whitespace-pre-wrap text-subtle-foreground">
                {body()}
              </p>
            </Show>
          </div>
          <div class="px-1 py-2">
            <div class="flex h-8 items-center gap-2 px-2">
              <SectionLabel>Files</SectionLabel>
              <span class="font-mono text-xs text-subtle-foreground tabular-nums">
                {detail().files.length}
              </span>
            </div>
            <ul class="flex flex-col">
              <For each={detail().files} keyed={(file) => file.path}>
                {(file) => (
                  <li>
                    <UnstyledButton
                      data-commit-file={file().path}
                      onClick={() =>
                        panel.stack.open(
                          {
                            kind: "diff",
                            path: file().path,
                            commit: props.hash,
                          },
                          `[data-commit-file="${CSS.escape(file().path)}"]`,
                        )
                      }
                      class="flex h-8 w-full cursor-default items-center gap-2 rounded-xl px-2 text-start outline-none transition-hover hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/30"
                    >
                      <span class="shrink-0 truncate text-sm">
                        {fileName(file().path)}
                      </span>
                      <span class="min-w-0 flex-1 truncate-start text-xs text-muted-foreground">
                        <bdi>{folderOf(file().path)}</bdi>
                      </span>
                      <span
                        class={[
                          "w-4 shrink-0 text-center font-mono text-xs",
                          statusColor(statusLetter(file().status)),
                        ]}
                      >
                        {statusLetter(file().status)}
                      </span>
                    </UnstyledButton>
                  </li>
                )}
              </For>
            </ul>
            <Show when={detail().truncated}>
              <p class="px-2 py-2 text-xs text-muted-foreground">
                Showing the first {detail().files.length} files.
              </p>
            </Show>
          </div>
        </Loading>
      </div>
    </ViewPage>
  );
}
