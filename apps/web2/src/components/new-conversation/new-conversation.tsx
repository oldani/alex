import type { CreateInput } from "@plugins/conversations/contract";
import { createMemo, flush, onSettled, Show, useContext } from "solid-js";
import { Composer } from "@/components/composer/composer";
import { createStart, WORKTREE_CODES } from "@/data/start";
import { uuidv7 } from "@/lib/ids";
import { AppStateContext } from "@/state/app-state";
import { branchLabel } from "@/state/git-branch-control";
import { selectionOf } from "@/state/model-choice";
import { CheckoutPicker } from "./checkout-picker";
import { Hero } from "./hero";
import { createProjectMenu, ProjectPicker } from "./project-picker";

/** The `/` screen: the hero and the composer, starting a conversation on Send. */
export function NewConversation() {
  const state = useContext(AppStateContext);
  const { data, store, setStore } = state;
  const menu = createProjectMenu();
  const start = createStart(
    data.starts,
    () => data.connection().kind === "connected",
  );

  onSettled(() => {
    if (!store.ui.firstLoad) return;
    const timer = setTimeout(
      () =>
        setStore((s) => {
          s.ui.firstLoad = false;
        }),
      500,
    );
    return () => clearTimeout(timer);
  });
  const delays = ["", "delay-50", "delay-100"] as const;
  const motion = (step: 0 | 1 | 2) =>
    store.ui.firstLoad
      ? [
          "transition-[opacity,translate] duration-300 ease-out starting:opacity-0 motion-safe:starting:translate-y-2",
          delays[step],
        ]
      : "";

  const project = () => state.project();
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

  const send = async (text: string) => {
    const p = project() ?? null;
    const model = state.models.model();
    const thinking = state.models.thinking();
    if (!model || !thinking)
      return { ok: false as const, message: "Choose a model." };
    const worktree = state.worktreeMode()
      ? { base: state.worktreeBase(), branch: state.worktreeBranch() }
      : undefined;
    const where = !p
      ? "Started in a scratch folder"
      : worktree
        ? `Started in ${p.name} · new worktree from ${worktree.base}`
        : branch()
          ? `Started in ${p.name} · ${branch()}`
          : `Started in ${p.name}`;
    const input: CreateInput = {
      id: store.nextId,
      projectId: p?.id ?? null,
      model: selectionOf(model),
      thinking,
      content: text.trim(),
      requestId: uuidv7(),
      ...(worktree ? { worktree } : {}),
    };
    setStore((s) => {
      s.draft = "";
      s.nextId = uuidv7();
      s.worktreeBase = undefined;
    });
    state.setErrors(() => ({ send: "", worktree: "" }));
    // Show the cleared box now: the start's transaction would hold these writes until it settles.
    flush();
    const result = await start(input);
    if (result.ok) {
      if (p) void data.projects.touch(p.id).catch(() => {});
      state.toaster(where, { duration: 3000 });
      return { ok: true as const };
    }
    setStore((s) => {
      // Keep what was typed meanwhile, after the refused text.
      s.draft = s.draft.trim() ? `${text}\n\n${s.draft}` : text;
      if (worktree) {
        s.checkout = "worktree";
        s.worktreeBase = worktree.base;
      }
    });
    const aboutWorktree =
      !!worktree && !!result.code && WORKTREE_CODES.has(result.code);
    state.setErrors(() => ({
      send: aboutWorktree ? "" : result.message,
      worktree: aboutWorktree ? result.message : "",
    }));
    return { ok: false as const, message: result.message };
  };

  return (
    <div class="flex flex-1 flex-col overflow-auto px-6 pt-8 pb-24 max-md:pb-6">
      <div class="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center text-center max-md:justify-between">
        <ProjectPicker
          menu={menu}
          projects={data.projects.projects() ?? []}
          current={project()}
          onSelect={(id) => state.selectProject(id)}
          onAddProject={() => state.openAddProject()}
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
          ref={(api) => state.registerComposer(api)}
          draft={store.draft}
          onDraftChange={(text) => {
            setStore((s) => {
              s.draft = text;
            });
            if (state.errors.send) state.setErrors((e) => ({ ...e, send: "" }));
          }}
          placeholder={placeholder()}
          send={send}
          disabledReason={state.disabledReason()}
          error={state.errors.send}
          models={state.models}
          onFocus={() => {
            if (project()) void state.checkout.refresh().catch(() => {});
          }}
          footerStart={
            <Show when={project()?.kind === "git" && project()}>
              {(p) => (
                <CheckoutPicker
                  value={store.checkout}
                  onChange={(value) => {
                    setStore((s) => {
                      s.checkout = value;
                    });
                    state.setErrors((e) => ({ ...e, worktree: "" }));
                  }}
                  displayPath={p().displayPath}
                  branch={branch()}
                  worktreeBranch={state.worktreeBranch()}
                  base={state.worktreeBase()}
                />
              )}
            </Show>
          }
          branch={state.branchControl()}
        />
      </div>
    </div>
  );
}
