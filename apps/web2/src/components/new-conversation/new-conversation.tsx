import { usePreloadRoute } from "@solidjs/router";
import { createMemo, onSettled, Show, useContext } from "solid-js";
import { Composer } from "@/components/composer/composer";
import { AppStateContext } from "@/state/app-state";
import { CommentTray } from "@/components/composer/comment-tray";
import { LayoutContext } from "@/components/layout/layout-context";
import { commentView, onUncommitted } from "@/state/comments";
import { createCompletions } from "@/state/completions";
import { branchLabel } from "@/state/git-branch-control";
import { CheckoutPicker } from "./checkout-picker";
import { Hero } from "./hero";
import { createProjectMenu, ProjectPicker } from "./project-picker";

/** The `/` screen: the hero and the composer, starting a conversation on Send. */
export function NewConversation() {
  const state = useContext(AppStateContext);
  const { data, draft } = state;
  const menu = createProjectMenu();

  // Sending opens the conversation at once: have its page's code ready before then.
  const preload = usePreloadRoute();
  // Any conversation's path warms the same page.
  onSettled(() => preload("/c/new"));
  onSettled(() => {
    state.projectPicker.register(
      (event) =>
        void menu.setOpen(true, event ? { event, reason: "shortcut" } : {}),
    );
    return () => state.projectPicker.register(undefined);
  });
  onSettled(() => {
    if (!state.firstLoad()) return;
    const timer = setTimeout(() => state.endFirstLoad(), 500);
    return () => clearTimeout(timer);
  });
  const delays = ["", "delay-50", "delay-100"] as const;
  const motion = (step: 0 | 1 | 2) =>
    state.firstLoad()
      ? [
          "transition-[opacity,translate] duration-300 ease-out starting:opacity-0 motion-safe:starting:translate-y-2",
          delays[step],
        ]
      : "";

  const project = () => state.project();
  const layout = useContext(LayoutContext);
  /** The previewed checkout's comments: the first message carries them. */
  const previews = createMemo(() => {
    const p = project();
    return p && !p.missing ? state.memory.previews.of(p.id) : undefined;
  });
  const carried = () => previews()?.comments() ?? [];
  const completions = createCompletions(data, () => {
    const p = project();
    if (p === undefined) return undefined;
    return p && !p.missing ? { project: p.id } : {};
  });
  const branch = () => {
    const repo = state.checkout.repo();
    return repo ? branchLabel(repo.branch, repo.head) : "";
  };
  const placeholder = createMemo(() => {
    const p = project();
    return p
      ? `Describe a task for ${p.name}, paste an error, or ask a question`
      : "Ask anything, or describe something to build from scratch";
  });

  return (
    <div class="flex flex-1 flex-col overflow-auto px-6 pt-8 pb-24 max-md:pb-6">
      <div class="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center text-center max-md:justify-between">
        <ProjectPicker
          menu={menu}
          projects={data.projects.projects() ?? []}
          current={project()}
          onSelect={(id) => state.selectProject(id)}
          onAddProject={() => state.dialogs.openAddProject()}
        >
          <div class="max-md:flex max-md:flex-1 max-md:items-center max-md:justify-center">
            <Hero
              menu={menu}
              projectName={project()?.name}
              onStartWithoutProject={() => state.selectProject(null)}
              motion={(step) => motion(step)}
            />
          </div>
        </ProjectPicker>
        <Composer
          class="mt-6"
          boxClass={motion(1)}
          footerClass={motion(2)}
          ref={(api) => state.composer.register(api)}
          draft={draft.text()}
          onDraftChange={(text) => draft.setText(text)}
          placeholder={placeholder()}
          send={(text) => draft.submit(text)}
          disabledReason={draft.disabledReason()}
          error={draft.sendError()}
          models={draft.models}
          completions={completions}
          sendableBlank={carried().length > 0}
          above={
            <CommentTray
              comments={carried()}
              onRemove={(id) => previews()?.remove(id)}
              onOpen={(comment) => {
                const p = project();
                if (!p) return;
                state.panel.reveal(`project:${p.id}`, commentView(comment));
                layout.showAside({ kind: "files" });
              }}
              note={
                draft.worktreeMode() &&
                onUncommitted(carried(), state.checkout.changes() ?? [])
                  ? `Some comments are on uncommitted changes. The new worktree starts from ${draft.worktreeBase()} and won't have them.`
                  : undefined
              }
            />
          }
          onFocus={() => {
            if (project()) void state.checkout.refresh().catch(() => {});
          }}
          footerStart={
            <Show when={project()?.kind === "git" && project()}>
              {(p) => (
                <CheckoutPicker
                  value={draft.checkout()}
                  onChange={(value) => draft.setCheckout(value)}
                  displayPath={p().displayPath}
                  branch={branch()}
                  worktreeBranch={draft.worktreeBranch()}
                  base={draft.worktreeBase()}
                />
              )}
            </Show>
          }
          branch={draft.branchControl()}
        />
      </div>
    </div>
  );
}
