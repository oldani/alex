import { Minus, Plus, Undo2 } from "@lucide/solid";
import { ReadBoundary } from "./read-boundary";
import { parseDiffFromFile } from "@pierre/diffs";
import type { Side, Stage } from "@plugins/files/contract";
import { createMemo, Show, useContext } from "solid-js";
import { CodeDiff } from "@/components/pierre/code-diff";
import { IconButton } from "@/components/ui/icon-button";
import { ViewPage } from "@/components/ui/view-stack";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { createCommentSurface } from "./comment-surface";
import {
  fileName,
  PanelContext,
  statusColor,
  statusLetter,
} from "./panel-context";

const kb = (size: number) =>
  size >= 1024 * 1024
    ? `${(size / 1024 / 1024).toFixed(1)} MB`
    : `${(size / 1024).toFixed(1)} KB`;

/** What to say instead of code for a side that has none. */
export function sideNote(side: Side) {
  if (side.kind === "binary") return `Binary file, ${kb(side.size)}`;
  if (side.kind === "tooLarge") return `Too large to show (${kb(side.size)})`;
  return "";
}

export function Note(props: { children: string }) {
  return (
    <p class="px-3 py-6 text-center text-xs text-muted-foreground">
      {props.children}
    </p>
  );
}

/** One file's diff: a stage of an uncommitted change, or a commit's. */
export function DiffView(props: {
  path: string;
  stage?: Stage;
  commit?: string;
}) {
  const panel = useContext(PanelContext);
  const answer = createMemo(() =>
    panel.query.diff({
      path: props.path,
      ...(props.stage ? { stage: props.stage } : {}),
      ...(props.commit ? { commit: props.commit } : {}),
    }),
  );
  const parsed = createMemo(() => {
    const value = answer();
    const note = sideNote(value.old) || sideNote(value.new);
    if (note) return { note };
    const old =
      value.old.kind === "text"
        ? { name: props.path, contents: value.old.text }
        : null;
    const next =
      value.new.kind === "text"
        ? { name: props.path, contents: value.new.text }
        : null;
    if (old?.contents === next?.contents) return { note: "No changes." };
    return { diff: parseDiffFromFile(old, next) };
  });
  const state = useContext(AppStateContext);
  const surface = createCommentSurface({
    store: panel.comments,
    place: () => ({
      path: props.path,
      view: "diff",
      stage: props.stage ?? null,
      commit: props.commit ?? null,
    }),
    texts: () => {
      const value = answer();
      return {
        old: value.old.kind === "text" ? value.old.text : undefined,
        new: value.new.kind === "text" ? value.new.text : undefined,
      };
    },
    now: () => state.now(),
  });
  const change = () =>
    panel.files.changes()?.find((c) => c.path === props.path);
  const letter = () => {
    const c = change();
    if (props.commit || !c) return "";
    return statusLetter(
      props.stage === "staged" ? c.staged : (c.unstaged ?? c.status),
    );
  };
  const act = (work: () => Promise<unknown>) => () =>
    work().then(
      () => panel.stack.back(),
      (error: unknown) => panel.toast(errorText(error)),
    );

  return (
    <ViewPage
      title={props.path}
      actions={
        <Show when={!props.commit && change()}>
          {(c) => (
            <Show
              when={props.stage === "staged"}
              fallback={
                <>
                  <Show when={c().status !== "conflicted"}>
                    <IconButton
                      label="Discard changes"
                      size="sm"
                      onClick={act(() =>
                        panel.files
                          .discard([props.path])
                          .then(() =>
                            panel.toast(
                              `Discarded changes to ${fileName(props.path)}`,
                            ),
                          ),
                      )}
                    >
                      <Undo2 />
                    </IconButton>
                  </Show>
                  <IconButton
                    label="Stage"
                    size="sm"
                    onClick={act(() => panel.files.stage([props.path]))}
                  >
                    <Plus />
                  </IconButton>
                </>
              }
            >
              <IconButton
                label="Unstage"
                size="sm"
                onClick={act(() => panel.files.unstage([props.path]))}
              >
                <Minus />
              </IconButton>
            </Show>
          )}
        </Show>
      }
    >
      <div class="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2 text-xs text-subtle-foreground">
        <Show when={letter()}>
          <span class={["font-mono", statusColor(letter())]}>{letter()}</span>
        </Show>
        {props.commit
          ? `Commit ${props.commit.slice(0, 7)}`
          : props.stage === "staged"
            ? "Staged"
            : "Not staged"}
      </div>
      <div class="min-h-0 flex-1 overflow-auto overscroll-contain bg-code">
        <ReadBoundary>
          <Show
            when={parsed().diff}
            fallback={<Note>{parsed().note ?? ""}</Note>}
          >
            {(diff) => (
              <>
                <surface.Above />
                <CodeDiff
                  fileDiff={diff()}
                  label={`Changes to ${props.path}`}
                  overflow="wrap"
                  lines={surface.lines()}
                />
              </>
            )}
          </Show>
        </ReadBoundary>
      </div>
    </ViewPage>
  );
}
