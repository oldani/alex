import { ChevronRight } from "@lucide/solid";
import { ReadBoundary } from "./read-boundary";
import { createMemo, Match, Show, Switch, useContext } from "solid-js";
import { CodeFile } from "@/components/pierre/code-file";
import { Button } from "@/components/ui/button";
import { ViewPage } from "@/components/ui/view-stack";
import { AppStateContext } from "@/state/app-state";
import { createCommentSurface } from "./comment-surface";
import { fileName, PanelContext } from "./panel-context";
import { Note, sideNote } from "./diff-view";

/** One file as it is on disk. A changed file links to its changes. */
export function FileView(props: { path: string }) {
  const panel = useContext(PanelContext);
  const side = createMemo(() => panel.query.read(props.path));
  const state = useContext(AppStateContext);
  const surface = createCommentSurface({
    store: panel.comments,
    place: () => ({
      path: props.path,
      view: "file",
      stage: null,
      commit: null,
    }),
    texts: () => {
      const value = side();
      return { new: value.kind === "text" ? value.text : undefined };
    },
    now: () => state.now(),
  });
  const changed = () =>
    panel.files.changes()?.some((c) => c.path === props.path) ?? false;
  return (
    <ViewPage title={props.path}>
      <Show when={changed()}>
        <div class="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5 text-xs text-subtle-foreground">
          <span class="flex-1">Changed</span>
          <Button
            variant="ghost"
            size="xs"
            iconSide="end"
            class="text-link"
            data-view-changes=""
            onClick={() =>
              panel.stack.open(
                { kind: "diff", path: props.path },
                "[data-view-changes]",
              )
            }
          >
            View changes
            <ChevronRight />
          </Button>
        </div>
      </Show>
      <div class="min-h-0 flex-1 overflow-auto overscroll-contain bg-code">
        <ReadBoundary>
          <Switch>
            <Match when={side().kind === "missing"}>
              <Note>This file no longer exists.</Note>
            </Match>
            <Match when={side().kind === "text" && side()}>
              {(text) => (
                <>
                  <surface.Above />
                  <CodeFile
                    name={fileName(props.path)}
                    contents={(text() as { text: string }).text}
                    label={props.path}
                    overflow="wrap"
                    lines={surface.lines()}
                  />
                </>
              )}
            </Match>
            <Match when={true}>
              <Note>{sideNote(side())}</Note>
            </Match>
          </Switch>
        </ReadBoundary>
      </div>
    </ViewPage>
  );
}
