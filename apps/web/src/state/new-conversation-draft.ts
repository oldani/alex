import type { ReviewComment } from "@plugins/chat/contract";
import type { CreateInput } from "@plugins/conversations/contract";
import type { Project, ConversationId, ProjectId } from "@alex/app/v1";
import { createMemo, createSignal, createStore, flush, until } from "solid-js";
import type { AppData } from "@/data/app-data";
import type { CheckoutFiles } from "@/data/checkout";
import { createStart, WORKTREE_CODES } from "@/data/start";
import { shortId, uuidv7, newConversationId } from "@/lib/ids";
import { gitBranchControl, type GitBranchControl } from "./git-branch-control";
import type { createPreviewComments } from "./comment-store";
import { prepareMessage } from "./comments";
import { createDraftModelChoice, selectionOf } from "./model-choice";

export type Checkout = "current" | "worktree";

/**
 * A message on its way to becoming a conversation: what was sent, where, and the IDs the server dedupes by. It stays
 * apart from the editable draft, so the owner can type the next message while it's sent.
 */
export type Submission = {
  input: CreateInput;
  text: string;
  /** The preview's comments it carries: removed once it starts, only while unchanged. */
  comments: readonly ReviewComment[];
  projectId: ProjectId | null;
  checkout: Checkout;
};

type Draft = {
  text: string;
  nextId: ConversationId;
  checkout: Checkout;
  /** A base the owner picked, for that project only; otherwise the base follows the checkout's branch. */
  base: { project: ProjectId; name: string } | undefined;
  sendError: string;
  worktreeError: string;
};

/** The new conversation the composer on `/` is writing: its text, where it starts, its model, and sending it. */
export function createNewConversationDraft(options: {
  data: AppData;
  project: () => Project | null | undefined;
  selectProject: (id: string | null) => void;
  /** The project's checkout, unwatched: the composer reads its branch. */
  checkout: CheckoutFiles;
  /** Comments on the project's checkout: the first message carries them. */
  previews: ReturnType<typeof createPreviewComments>;
  /** Where the page is, and going somewhere: sending opens the new conversation at once. */
  route: { at: () => string; go: (path: string) => void };
  /** Settings › Providers, from the model picker. */
  openProviders: () => void;
}) {
  const { data, project, checkout } = options;
  const [draft, setDraft] = createStore<Draft>({
    text: "",
    nextId: newConversationId(),
    checkout: "current",
    base: undefined,
    sendError: "",
    worktreeError: "",
  });
  /** The submissions being started, by conversation: each page shows its own until the conversation exists. */
  const [starts, setStarts] = createSignal<readonly Submission[]>([]);
  /** A submission that got no answer: sending the same text there again reuses its IDs. */
  const [uncertain, setUncertain] = createSignal<Submission>();
  const models = createDraftModelChoice(data, options.openProviders);
  const start = createStart(
    data.starts,
    () => data.connection().kind === "connected",
  );

  const worktreeMode = createMemo(
    () => draft.checkout === "worktree" && project()?.kind === "git",
  );
  const base = createMemo(() => {
    const picked = draft.base;
    const p = project();
    if (picked && p && picked.project === p.id) return picked.name;
    const repo = checkout.repo();
    return repo?.branch ?? repo?.head ?? "";
  });
  const branch = createMemo(() => `alex/${shortId(draft.nextId)}`);
  const setBase = (name: string) => {
    const p = project();
    if (!p) return;
    setDraft((d) => {
      d.base = { project: p.id, name };
      d.worktreeError = "";
    });
  };

  const branchControl = createMemo((): GitBranchControl | undefined =>
    gitBranchControl({
      project: project() ?? undefined,
      repo: checkout.repo(),
      worktree: worktreeMode(),
      base: base(),
      setBase,
      baseError: draft.worktreeError,
      switchBranch: (name) => checkout.switchBranch(name),
    }),
  );

  const disabledReason = createMemo(() => {
    const list = data.providers.models();
    if (list === undefined) return "Loading models…";
    if (list.length === 0) return "Connect a provider to start.";
    const missing = models.missing();
    if (missing) {
      const provider =
        data.providers.statuses()?.find((p) => p.id === missing.provider)
          ?.name ?? missing.provider;
      return `${provider} ${missing.modelId} isn't available. Choose another model.`;
    }
    if (!models.model()) return "Choose a model.";
    if (project()?.missing)
      return "Project folder not found. Choose another project.";
    if (worktreeMode()) {
      if (checkout.repo() === undefined)
        return "Loading the checkout's git branch…";
      if (!base()) return "Choose a base branch for the worktree.";
    }
    return "";
  });

  /**
   * The submission for `text`, prepared like every send: its comments marked outdated where their lines are gone, and
   * refused over the server's limit. An uncertain one sent again keeps its IDs, so the server answers it once.
   */
  async function submission(
    text: string,
    carry: boolean,
  ): Promise<{ ok: true; sent: Submission } | { ok: false; message: string }> {
    const p = project() ?? null;
    const model = models.model();
    const thinking = models.thinking();
    if (!model || !thinking) return { ok: false, message: "Choose a model." };
    const comments = p && carry ? options.previews.of(p.id).comments() : [];
    const worktree = worktreeMode()
      ? { base: base(), branch: branch() }
      : undefined;
    const id = draft.nextId;
    const prepared = await prepareMessage(text.trim(), comments, checkout);
    if (!prepared.ok) return prepared;
    const content = prepared.content;
    const previous = uncertain();
    if (
      previous &&
      previous.input.content === content &&
      previous.projectId === (p?.id ?? null)
    )
      return { ok: true, sent: previous };
    return {
      ok: true,
      sent: {
        text,
        comments,
        projectId: p?.id ?? null,
        checkout: worktree ? "worktree" : "current",
        input: {
          id,
          projectId: p?.id ?? null,
          model: selectionOf(model),
          thinking,
          content,
          requestId: uuidv7(),
          ...(worktree ? { worktree } : {}),
        },
      },
    };
  }

  /** Gives a submission that didn't start back to the composer, keeping whatever was typed since. */
  function recover(
    sent: Submission,
    message: string,
    code: string | undefined,
  ) {
    const aboutWorktree =
      !!sent.input.worktree && !!code && WORKTREE_CODES.has(code);
    const untouched = !draft.text.trim();
    setDraft((d) => {
      d.text = untouched ? sent.text : `${sent.text}\n\n${d.text}`;
      d.sendError = aboutWorktree ? "" : message;
      d.worktreeError = aboutWorktree ? message : "";
      // Where it was going comes back too, unless the owner already started on something else.
      if (untouched && sent.input.worktree && sent.projectId) {
        d.checkout = "worktree";
        d.base = { project: sent.projectId, name: sent.input.worktree.base };
      }
    });
  }

  return {
    models,
    /** The ID the conversation this draft starts will have. */
    nextId: () => draft.nextId,
    text: () => draft.text,
    setText(text: string) {
      setDraft((d) => {
        d.text = text;
        d.sendError = "";
      });
    },
    sendError: () => draft.sendError,
    checkout: () => draft.checkout,
    setCheckout(value: Checkout) {
      setDraft((d) => {
        d.checkout = value;
        d.worktreeError = "";
      });
    },
    worktreeMode,
    worktreeBase: base,
    worktreeBranch: branch,
    branchControl,
    disabledReason,
    /** The submission starting conversation `id`, while it starts. */
    starting: (id: string | undefined) =>
      starts().find((sent) => sent.input.id === id),
    /**
     * Sends `text` as a new conversation and opens it at once. A submission that doesn't start comes back to the
     * composer on `/`, if the owner is still on its page. Hands-free sends leave the preview's comments out.
     */
    async submit(
      text: string,
      carry: { comments: boolean } = { comments: true },
    ) {
      const prepared = await submission(text, carry.comments);
      if (!prepared.ok) {
        setDraft((d) => {
          d.sendError = prepared.message;
        });
        return prepared;
      }
      const sent = prepared.sent;
      setUncertain(undefined);
      setDraft((d) => {
        // Typing while the comments were checked stays in the composer.
        if (d.text === text) d.text = "";
        d.nextId = newConversationId();
        d.sendError = "";
        d.worktreeError = "";
      });
      setStarts((list) => [...list, sent]);
      // Show the cleared box and the new page now: the start's transaction would hold these writes until it settles.
      flush();
      const page = `/c/${sent.input.id}`;
      options.route.go(page);
      // Start once the page is open: begun alongside the navigation, the start would hold it until it answers.
      await until(() => options.route.at() === page, { timeout: 2000 }).catch(
        () => {},
      );
      const result = await start(sent.input);
      setStarts((list) => list.filter((other) => other !== sent));
      if (result.ok) {
        if (sent.projectId) {
          void data.projects.touch(sent.projectId).catch(() => {});
          options.previews.removeSent(sent.projectId, sent.comments);
        }
        return { ok: true as const };
      }
      if (!result.refused) setUncertain(sent);
      recover(sent, result.message, result.code);
      // Back to the composer, with its project, only from the failed start's own page.
      if (options.route.at() === page) options.selectProject(sent.projectId);
      return { ok: false as const, message: result.message };
    },
    /** Starts over: a new ID, the current checkout, and the model from settings. */
    reset() {
      setUncertain(undefined);
      setDraft((d) => {
        d.text = "";
        d.nextId = newConversationId();
        d.checkout = "current";
        d.base = undefined;
        d.sendError = "";
        d.worktreeError = "";
      });
      models.reset();
    },
  };
}

export type NewConversationDraft = ReturnType<
  typeof createNewConversationDraft
>;
