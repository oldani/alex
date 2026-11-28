import type { ReviewComment } from "@plugins/chat/contract";
import type { CreateInput } from "@plugins/conversations/contract";
import type { Project } from "@plugins/projects/contract";
import { createMemo, createSignal, createStore, flush } from "solid-js";
import type { Toaster } from "@/components/ui/toast";
import type { AppData } from "@/data/app-data";
import type { CheckoutFiles } from "@/data/checkout";
import { createStart, WORKTREE_CODES } from "@/data/start";
import { shortId, uuidv7 } from "@/lib/ids";
import {
  branchLabel,
  gitBranchControl,
  type GitBranchControl,
} from "./git-branch-control";
import type { createPreviewComments } from "./comment-store";
import { commentsMessage } from "./comments";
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
  projectId: string | null;
  checkout: Checkout;
  /** What the toast says once it starts, as the composer showed it when it was sent. */
  where: string;
};

type Draft = {
  text: string;
  nextId: string;
  checkout: Checkout;
  /** A base the owner picked, for that project only; otherwise the base follows the checkout's branch. */
  base: { project: string; name: string } | undefined;
  sendError: string;
  worktreeError: string;
};

/** The new conversation the composer on `/` is writing: its text, where it starts, its model, and sending it. */
export function createNewConversationDraft(options: {
  data: AppData;
  toaster: Toaster;
  project: () => Project | null | undefined;
  selectProject: (id: string | null) => void;
  /** The project's checkout, unwatched: the composer reads its branch. */
  checkout: CheckoutFiles;
  /** Comments on the project's checkout: the first message carries them. */
  previews: ReturnType<typeof createPreviewComments>;
}) {
  const { data, toaster, project, checkout } = options;
  const [draft, setDraft] = createStore<Draft>({
    text: "",
    nextId: uuidv7(),
    checkout: "current",
    base: undefined,
    sendError: "",
    worktreeError: "",
  });
  /** A submission that got no answer: sending the same text there again reuses its IDs. */
  const [uncertain, setUncertain] = createSignal<Submission>();
  const models = createDraftModelChoice(data);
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

  /** The submission for `text`: an uncertain one sent again keeps its IDs, so the server answers it once. */
  function submission(text: string): Submission | undefined {
    const p = project() ?? null;
    const model = models.model();
    const thinking = models.thinking();
    if (!model || !thinking) return undefined;
    const comments = p ? options.previews.of(p.id).comments() : [];
    const content = commentsMessage(text.trim(), comments);
    const previous = uncertain();
    if (
      previous &&
      previous.input.content === content &&
      previous.projectId === (p?.id ?? null)
    )
      return previous;
    const worktree = worktreeMode()
      ? { base: base(), branch: branch() }
      : undefined;
    const repo = checkout.repo();
    const on = repo ? branchLabel(repo.branch, repo.head) : "";
    return {
      text,
      comments,
      projectId: p?.id ?? null,
      checkout: worktree ? "worktree" : "current",
      where: !p
        ? "Started in a scratch folder"
        : worktree
          ? `Started in ${p.name} · new worktree from ${worktree.base}`
          : on
            ? `Started in ${p.name} · ${on}`
            : `Started in ${p.name}`,
      input: {
        id: draft.nextId,
        projectId: p?.id ?? null,
        model: selectionOf(model),
        thinking,
        content,
        requestId: uuidv7(),
        ...(worktree ? { worktree } : {}),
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
    if (untouched && (project()?.id ?? null) !== sent.projectId)
      options.selectProject(sent.projectId);
  }

  return {
    models,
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
    /** Sends `text` as a new conversation. The box clears at once; a submission that doesn't start comes back. */
    async submit(text: string) {
      const sent = submission(text);
      if (!sent) return { ok: false as const, message: "Choose a model." };
      setUncertain(undefined);
      setDraft((d) => {
        d.text = "";
        d.nextId = uuidv7();
        d.sendError = "";
        d.worktreeError = "";
      });
      // Show the cleared box now: the start's transaction would hold these writes until it settles.
      flush();
      const result = await start(sent.input);
      if (result.ok) {
        if (sent.projectId) {
          void data.projects.touch(sent.projectId).catch(() => {});
          options.previews.removeSent(sent.projectId, sent.comments);
        }
        toaster(sent.where, { duration: 3000 });
        return { ok: true as const };
      }
      if (!result.refused) setUncertain(sent);
      recover(sent, result.message, result.code);
      return { ok: false as const, message: result.message };
    },
    /** Starts over: a new ID, the current checkout, and the model from settings. */
    reset() {
      setUncertain(undefined);
      setDraft((d) => {
        d.text = "";
        d.nextId = uuidv7();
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
