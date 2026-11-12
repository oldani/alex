import {
  configure,
  AgentDoc,
  LiveDoc,
  type Conversation,
  type ConversationId,
  type EntryId,
  type SubmissionDraft,
  type SubmissionId,
} from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai";
import type {
  ConversationMeta,
  CreateConversationBody,
  EntriesQuery,
  ModelSelection,
  SubmitBody,
  UpdateConversationBody,
  UserContent,
} from "@alex/protocol";
import { PluginError } from "@earendil-works/chord";
import type { ScratchStore } from "../projects/scratch.js";
import { AlexConversationDoc, textOf } from "./conversation-doc.js";
import { AgentError } from "./errors.js";
import type { Agent } from "./harness.js";
import { decodeId } from "./ids.js";
import type { ResourceLoader } from "../../plugins/resources/loader.ts";

/** What the legacy service needs of projects; phase 3 reads the `ProjectData` object instead. */
type Projects = {
  requireAvailable(id: string): Promise<{ path: string }>;
  exists(id: string): Promise<boolean>;
  touch(id: string): Promise<void>;
};

const TITLE_LENGTH = 80;
/** The first line of the first message, until an automatic or user title replaces it. */
export function fallbackTitle(content: CreateConversationBody["content"]) {
  const line = textOf(content).trim().split("\n")[0]?.trim() ?? "";
  return line.slice(0, TITLE_LENGTH) || "New conversation";
}

/** A live conversation with its Alex document; deleted and unknown ones throw. */
export async function getConversation(agent: Agent, id: string) {
  const harness = agent.get().harness;
  const conversationId = decodeId<ConversationId>(id);
  const doc = await harness.snapshot(
    AlexConversationDoc,
    conversationId,
    BACKGROUND_CONTEXT,
  );
  if (doc && doc.deletedAt !== null)
    throw new AgentError("deleted", "Conversation was deleted");
  const conversation =
    doc && (await harness.conversation(conversationId, BACKGROUND_CONTEXT));
  if (!doc || !conversation)
    throw new AgentError("not_found", "Conversation not found");
  return { conversation, doc };
}

export function createConversationService(options: {
  agent: Agent;
  models: Models;
  projects: Projects;
  scratch: ScratchStore;
  resources: ResourceLoader;
}) {
  const { agent, models, projects, scratch, resources } = options;
  /**
   * `/template args` and `/skill:name args` as the text they expand to, as pi expands them before prompting; the
   * transcript keeps the expanded message. Other text, including unknown commands, is unchanged. Scratch folders
   * have global resources only.
   */
  function expand(
    content: UserContent,
    cwd: string | undefined,
    scratch: boolean,
  ): UserContent {
    const expandText = (text: string) =>
      resources.expand(scratch || !cwd ? null : cwd, text) ?? text;
    if (typeof content === "string") return expandText(content);
    const [first, ...rest] = content;
    return first?.type === "text"
      ? [{ type: "text", text: expandText(first.text) }, ...rest]
      : content;
  }
  // Serializes concurrent retries until the first finishes; the index answers later ones.
  const creating = new Map<string, Promise<{ conversationId: string }>>();

  async function requireModel(model: ModelSelection) {
    if (
      !models.getModel(model.provider, model.modelId) ||
      !(await models.checkAuth(model.provider).catch(() => undefined))
    )
      throw new AgentError(
        "model_unavailable",
        "Connect this model's provider in Settings",
      );
  }
  async function projectPath(projectId: string) {
    try {
      return (await projects.requireAvailable(projectId)).path;
    } catch (error) {
      if (error instanceof PluginError && error.code === "project_not_found")
        throw new AgentError(
          "project_missing",
          "Choose an existing project folder",
        );
      throw error;
    }
  }
  /** Admits a draft unless the conversation was deleted; a new input reopens a settled conversation. */
  function admit(conversation: Conversation, draft: SubmissionDraft) {
    return conversation.commit(async (tx) => {
      const doc = await tx.doc(AlexConversationDoc, conversation.id);
      if (doc.deletedAt !== null)
        throw new AgentError("deleted", "Conversation was deleted");
      const existing =
        draft.requestId === undefined
          ? undefined
          : await tx.submissionByRequest(conversation.id, draft.requestId);
      let prepared = draft;
      // Deduplicate on the admission line before consulting mutable resource files.
      if (!existing && draft.type === "input") {
        const { cwd } = await tx.doc(AgentDoc, conversation.id);
        prepared = {
          ...draft,
          content: expand(draft.content, cwd, doc.scratch),
        };
      }
      // Let Durable enforce request-ID/type compatibility, including on retries.
      const submissionId = await conversation.submit(tx, prepared);
      if (!existing) doc.settled = false;
      return { submissionId, projectId: doc.projectId };
    }, BACKGROUND_CONTEXT);
  }
  async function meta(id: string): Promise<ConversationMeta> {
    const { conversation, doc } = await getConversation(agent, id);
    const [state, projectExists] = await Promise.all([
      conversation.agent(BACKGROUND_CONTEXT),
      doc.projectId === null ? true : projects.exists(doc.projectId),
    ]);
    const summary = agent.get().index.get(conversation.id);
    return {
      id,
      title: doc.title,
      projectId: doc.projectId,
      createdAt: doc.createdAt,
      updatedAt: summary?.updatedAt ?? doc.createdAt,
      status: summary?.status ?? (doc.settled ? "settled" : "waiting"),
      cwd: state.cwd ?? "",
      projectMissing: !projectExists,
      ...(state.model ? { model: state.model } : {}),
      thinking: state.thinkingLevel,
    };
  }
  /**
   * Deletion is retryable even if abort or scratch removal previously failed. `discard` also forgets the
   * creating request, so a client retrying a failed creation gets a fresh conversation.
   */
  async function remove(id: ConversationId, discard = false) {
    const harness = agent.get().harness;
    const [doc, conversation] = await Promise.all([
      harness.snapshot(AlexConversationDoc, id, BACKGROUND_CONTEXT),
      harness.conversation(id, BACKGROUND_CONTEXT),
    ]);
    if (!doc || !conversation)
      throw new AgentError("not_found", "Conversation not found");
    const { cwd } = await conversation.agent(BACKGROUND_CONTEXT);
    await conversation.commit(async (tx) => {
      const value = await tx.doc(AlexConversationDoc, id);
      value.deletedAt ??= Date.now();
      if (discard) delete value.requestId;
    }, BACKGROUND_CONTEXT);
    await conversation.abort(BACKGROUND_CONTEXT);
    if (doc.scratch && cwd) await scratch.removeScratch(cwd);
  }
  async function createOnce(body: CreateConversationBody) {
    const { requestId, content } = body;
    const previous = agent.get().index.byRequestId(requestId);
    if (previous !== undefined) {
      const { conversation } = await getConversation(agent, String(previous));
      // Recover a crash between creation and its first admission, or reuse that admission.
      await admit(conversation, { type: "input", content, requestId });
      return { conversationId: String(previous) };
    }
    await requireModel(body.model);
    const cwd =
      body.projectId === null
        ? (await scratch.createScratch()).path
        : await projectPath(body.projectId);
    let conversation: Conversation;
    try {
      conversation = await agent.get().harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent: { cwd, model: body.model, thinkingLevel: body.thinking },
          init: async (tx, id) => {
            Object.assign(await tx.doc(AlexConversationDoc, id), {
              title: fallbackTitle(content),
              titleSource: "auto",
              projectId: body.projectId,
              scratch: body.projectId === null,
              settled: false,
              deletedAt: null,
              createdAt: Date.now(),
              requestId,
            });
          },
        },
        BACKGROUND_CONTEXT,
      );
    } catch (error) {
      if (body.projectId === null) await scratch.removeScratch(cwd);
      throw error;
    }
    try {
      await admit(conversation, {
        type: "input",
        content,
        requestId,
      });
    } catch (error) {
      await remove(conversation.id, true);
      throw error;
    }
    if (body.projectId) await projects.touch(body.projectId);
    return { conversationId: String(conversation.id) };
  }

  return {
    list: () => agent.get().index.list(),
    meta,
    /** The conversation's cwd, and whether it is a scratch folder (which has no project resources). */
    async location(id: string) {
      const { conversation, doc } = await getConversation(agent, id);
      const { cwd } = await conversation.agent(BACKGROUND_CONTEXT);
      return { cwd: cwd ?? null, scratch: doc.scratch };
    },
    create(body: CreateConversationBody) {
      let result = creating.get(body.requestId);
      if (!result) {
        result = createOnce(body).finally(() =>
          creating.delete(body.requestId),
        );
        creating.set(body.requestId, result);
      }
      return result;
    },
    async submit(id: string, body: SubmitBody) {
      const { conversation } = await getConversation(agent, id);
      const { submissionId, projectId } = await admit(conversation, {
        type: "input",
        content: body.content,
        requestId: body.requestId,
        whenBusy: body.mode,
      });
      if (projectId) await projects.touch(projectId);
      return { submissionId: String(submissionId) };
    },
    async withdraw(id: string, submissionId: string) {
      const { conversation } = await getConversation(agent, id);
      const submission = await agent
        .get()
        .harness.submission(
          decodeId<SubmissionId>(submissionId),
          BACKGROUND_CONTEXT,
        );
      if (
        !submission ||
        (await submission.status(BACKGROUND_CONTEXT)).conversationId !==
          conversation.id
      )
        throw new AgentError("not_found", "Queued message not found");
      await submission.abort(BACKGROUND_CONTEXT);
    },
    async abort(id: string) {
      const { conversation } = await getConversation(agent, id);
      await conversation.abort(BACKGROUND_CONTEXT);
    },
    async continueRun(id: string, requestId: string) {
      const { conversation } = await getConversation(agent, id);
      const { submissionId } = await admit(conversation, {
        type: "continue",
        requestId,
      });
      return { submissionId: String(submissionId) };
    },
    async update(id: string, change: UpdateConversationBody) {
      const { conversation } = await getConversation(agent, id);
      if (change.model) await requireModel(change.model);
      // Checks and writes share the admission line, so settling cannot race a new run.
      await conversation.commit(async (tx) => {
        const doc = await tx.doc(AlexConversationDoc, conversation.id);
        if (doc.deletedAt !== null)
          throw new AgentError("deleted", "Conversation was deleted");
        if (change.settled && (await tx.doc(LiveDoc, conversation.id)).run)
          throw new AgentError(
            "busy",
            "Stop the conversation before settling it",
          );
        if (change.title !== undefined) {
          doc.title = change.title.trim();
          doc.titleSource = "user";
        }
        if (change.settled !== undefined) doc.settled = change.settled;
        await configure(tx, conversation.id, {
          ...(change.model ? { model: change.model } : {}),
          ...(change.thinking ? { thinkingLevel: change.thinking } : {}),
        });
      }, BACKGROUND_CONTEXT);
      return meta(id);
    },
    async delete(id: string) {
      await remove(decodeId<ConversationId>(id));
    },
    /**
     * A page of history between inclusive entry bounds. `next`, when more remain, is the bound for the
     * next page in the same order: `max` when descending, `min` when ascending.
     */
    async entries(id: string, query: EntriesQuery) {
      const { conversation } = await getConversation(agent, id);
      const order = query.order ?? "descending";
      const page = await conversation.entries(
        {
          ...(query.min ? { minEntryId: decodeId<EntryId>(query.min) } : {}),
          ...(query.max ? { maxEntryId: decodeId<EntryId>(query.max) } : {}),
          order,
        },
        query.limit ?? 50,
        undefined,
        BACKGROUND_CONTEXT,
      );
      const last = page.items.at(-1);
      const next = last && last.id + (order === "descending" ? -1 : 1);
      return {
        items: page.items,
        ...(page.next && next ? { next: String(next) } : {}),
      };
    },
  };
}
export type ConversationService = ReturnType<typeof createConversationService>;
