import { ChevronRight } from "@lucide/solid";
import type { CommitSummary } from "@plugins/files/contract";
import {
  createEffect,
  createSignal,
  For,
  onSettled,
  Show,
  useContext,
} from "solid-js";
import { UnstyledButton } from "@/components/ui/button";
import { AppStateContext } from "@/state/app-state";
import { age } from "@/lib/time";
import { shortHash } from "@/state/git-branch-control";
import { PanelContext } from "./panel-context";

const PAGE = 50;

/** The branch's commits, newest first, paging in as the end of the list scrolls into view. */
export function CommitTimeline() {
  const panel = useContext(PanelContext);
  const state = useContext(AppStateContext);
  const [commits, setCommits] = createSignal<CommitSummary[]>([]);
  const [more, setMore] = createSignal(false);
  const [error, setError] = createSignal(false);
  let loading = false;
  let generation = 0;

  const load = async (skip: number) => {
    if (loading) return;
    loading = true;
    const mine = generation;
    try {
      const page = await panel.files.log({ skip, limit: PAGE });
      if (mine !== generation) return;
      setCommits((list) =>
        skip === 0 ? page.commits : [...list, ...page.commits],
      );
      setMore(page.more);
      setError(false);
    } catch {
      if (mine === generation) setError(true);
    } finally {
      loading = false;
    }
  };
  // The log changes only when HEAD moves (a commit, a branch switch): a refresh for an edit leaves the loaded pages.
  createEffect(
    () => {
      const repo = panel.files.repo();
      return repo === undefined ? undefined : `${repo?.branch}\0${repo?.head}`;
    },
    (head) => {
      if (head === undefined) return;
      generation += 1;
      loading = false;
      // A server call reads its reference: not from the effect itself.
      queueMicrotask(() => void load(0));
    },
  );

  let sentinel: HTMLDivElement | undefined;
  onSettled(() => {
    if (!sentinel) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && more())
        void load(commits().length);
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  });

  return (
    <div class="relative pb-2">
      <Show when={commits().length > 0}>
        <span
          aria-hidden="true"
          class="absolute top-3 bottom-3 left-3.5 w-px bg-border"
        />
      </Show>
      <ol class="flex flex-col">
        <For each={commits()} keyed={(commit) => commit.hash}>
          {(commit) => (
            <li>
              <UnstyledButton
                data-commit={commit().hash}
                onClick={() =>
                  panel.stack.open(
                    {
                      kind: "commit",
                      hash: commit().hash,
                      short: commit().short,
                    },
                    `[data-commit="${commit().hash}"]`,
                  )
                }
                class="relative flex w-full cursor-default items-center gap-2.5 rounded-xl py-1.5 ps-2.5 pe-2 text-start outline-none transition-hover hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/30"
              >
                <span
                  aria-hidden="true"
                  class="relative size-2.5 shrink-0 self-start rounded-full bg-muted-foreground mt-1.5"
                />
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate text-sm">{commit().subject}</span>
                  <span class="truncate text-xs text-muted-foreground">
                    <span class="font-mono tabular-nums">
                      {shortHash(commit().hash)}
                    </span>
                    {" · "}
                    {commit().author}
                    {" · "}
                    <span class="font-mono tabular-nums">
                      {age(commit().time, state.now())}
                    </span>
                  </span>
                </span>
                <ChevronRight
                  size={12}
                  class="shrink-0 text-muted-foreground"
                />
              </UnstyledButton>
            </li>
          )}
        </For>
      </ol>
      <Show when={error()}>
        <p role="alert" class="px-3 py-2 text-xs text-muted-foreground">
          Couldn't load the commits.
        </p>
      </Show>
      <div ref={(element) => (sentinel = element)} class="h-px" />
    </div>
  );
}
