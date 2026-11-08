import {
  AgentDoc,
  LiveDoc,
  ConversationBusy,
  ConversationIdle,
  SessionFailed,
  type ConversationId,
  type EntryId,
  type SubmissionId,
  type ConversationWindow,
  type Conversation,
  type SubmissionDraft,
} from "@earendil-works/pi-durable";
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai";
import type {
  ConversationMeta,
  CreateConversationBody,
  SubmitBody,
  UpdateConversationBody,
  EntriesQuery,
} from "@alex/protocol";
import type { Projects } from "../projects/store.js";
import { ProjectError } from "../projects/errors.js";
import type { ScratchStore } from "../projects/scratch.js";
import { AlexConversationDoc } from "./conversation-doc.js";
import { AgentError } from "./errors.js";
import type { Agent } from "./harness.js";
export { openAgent, agentSettings, type Agent } from "./harness.js";
export type { AlexConversation } from "./conversation-doc.js";

export function decodeId<I extends ConversationId | EntryId | SubmissionId>(
  value: string,
): I {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new AgentError("invalid_id", "Invalid ID");
  // Durable 1.5.0 exposes numeric brands but no public ID decoder. JSON keeps
  // these as numbers inside views/entries; Alex routes and command replies use strings.
  return Number(value) as I;
}
async function durable<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ConversationBusy)
      throw new AgentError("busy", "Conversation is working");
    if (error instanceof ConversationIdle)
      throw new AgentError("idle", "Conversation is idle");
    if (error instanceof SessionFailed)
      throw new AgentError("unavailable", "Agent storage is unavailable");
    throw error;
  }
}
async function getConversation(
  agent: Agent,
  id: string,
  context = BACKGROUND_CONTEXT,
) {
  const harness = agent.get().harness;
  const conversationId = decodeId<ConversationId>(id);
  const meta = await harness.snapshot(
    AlexConversationDoc,
    conversationId,
    context,
  );
  if (meta?.deletedAt !== null && meta?.deletedAt !== undefined)
    throw new AgentError("deleted", "Conversation was deleted");
  const conversation = meta
    ? await harness.conversation(conversationId, context)
    : undefined;
  if (!conversation)
    throw new AgentError("not_found", "Conversation not found");
  return conversation;
}
export async function watchConversation(
  agent: Agent,
  id: string,
  window: { from?: string; min?: number } = {},
  context: Context = BACKGROUND_CONTEXT,
) {
  const bounds: ConversationWindow = {
    ...(window.min !== undefined ? { min: window.min } : {}),
    ...(window.from !== undefined
      ? { from: decodeId<EntryId>(window.from) }
      : {}),
  };
  return durable(async () =>
    (await getConversation(agent, id, context)).watch(context, bounds),
  );
}
export async function scratchPaths(agent: Agent) {
  const { harness, index } = agent.get();
  const paths: string[] = [];
  for (const id of index.scratchIds()) {
    const state = await harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT);
    if (state?.cwd) paths.push(state.cwd);
  }
  return paths;
}
export const listConversations = (agent: Agent) => agent.get().index.list();
export const observeConversations = (agent: Agent, listener: () => void) =>
  agent.get().index.subscribe(listener);

const CREATE_TTL = 10 * 60_000;
export function createConversationService(options: {
  agent: Agent;
  models: Models;
  projects: Projects;
  scratch: ScratchStore;
}) {
  const { agent, models, projects, scratch } = options;
  // A promise reserves the key before any await, also serializing concurrent retries.
  const creates = new Map<
    string,
    { at: number; result: Promise<{ conversationId: string }> }
  >();
  async function requireModel(model: CreateConversationBody["model"]) {
    if (
      !models.getModel(model.provider, model.modelId) ||
      !(await models.checkAuth(model.provider).catch(() => undefined))
    )
      throw new AgentError(
        "model_unavailable",
        "Connect this model's provider in Settings",
      );
  }
  async function meta(id: string): Promise<ConversationMeta> {
    const conversation = await getConversation(agent, id);
    const [doc, resolved, live, allProjects] = await Promise.all([
      agent
        .get()
        .harness.snapshot(
          AlexConversationDoc,
          conversation.id,
          BACKGROUND_CONTEXT,
        ),
      conversation.agent(BACKGROUND_CONTEXT),
      agent
        .get()
        .harness.snapshot(LiveDoc, conversation.id, BACKGROUND_CONTEXT),
      projects.list(),
    ]);
    if (!doc || doc.deletedAt !== null)
      throw new AgentError("deleted", "Conversation was deleted");
    const summary = agent
      .get()
      .index.list()
      .find((row) => row.id === id);
    return {
      id,
      title: doc.title,
      projectId: doc.projectId,
      createdAt: doc.createdAt,
      updatedAt: summary?.updatedAt ?? doc.createdAt,
      status: live?.run ? "working" : doc.settled ? "settled" : "waiting",
      cwd: resolved.cwd ?? "",
      projectMissing:
        doc.projectId !== null &&
        !allProjects.some((project) => project.id === doc.projectId),
      ...(resolved.model ? { model: resolved.model } : {}),
      thinking: resolved.thinkingLevel,
    };
  }
  async function remove(id: string) {
    // Deletion is retryable even if abort or scratch removal previously failed.
    const harness = agent.get().harness;
    const conversationId = decodeId<ConversationId>(id);
    const doc = await harness.snapshot(
      AlexConversationDoc,
      conversationId,
      BACKGROUND_CONTEXT,
    );
    const conversation = doc
      ? await harness.conversation(conversationId, BACKGROUND_CONTEXT)
      : undefined;
    if (!doc || !conversation)
      throw new AgentError("not_found", "Conversation not found");
    const state = await conversation.agent(BACKGROUND_CONTEXT);
    await conversation.commit(async (tx) => {
      const value = await tx.doc(AlexConversationDoc, conversationId);
      value.deletedAt ??= Date.now();
    }, BACKGROUND_CONTEXT);
    await conversation.abort(BACKGROUND_CONTEXT);
    if (doc.scratch && state.cwd) await scratch.removeScratch(state.cwd);
  }
  async function create(body: CreateConversationBody) {
    for (const [key, entry] of creates)
      if (Date.now() - entry.at > CREATE_TTL) creates.delete(key);
    const existing = creates.get(body.requestId);
    if (existing) {
      const result = await existing.result;
      await getConversation(agent, result.conversationId);
      return result;
    }
    const result = durable(async () => {
      // Rebuilt index contains persisted creation request IDs, including after restart.
      const previous = agent.get().index.byRequestId(body.requestId);
      if (previous) {
        const conversation = await getConversation(agent, previous);
        const submission = await conversation.commit(
          (tx) => tx.submissionByRequest(conversation.id, body.requestId),
          BACKGROUND_CONTEXT,
        );
        if (!submission) {
          // Recover a crash between creation and its first admission.
          await admit(conversation, {
            type: "input",
            content: body.content,
            requestId: body.requestId,
          });
        }
        return { conversationId: previous };
      }
      await requireModel(body.model);
      let cwd: string;
      if (body.projectId !== null) {
        try {
          cwd = (await projects.requireAvailable(body.projectId)).path;
        } catch (error) {
          if (
            !(error instanceof ProjectError) ||
            (error.kind !== "not_found" && error.kind !== "missing")
          )
            throw error;
          throw new AgentError(
            "project_missing",
            "Choose an existing project folder",
          );
        }
      } else cwd = (await scratch.createScratch()).path;
      let conversation: Conversation;
      try {
        conversation = await agent.get().harness.createConversation(
          {
            ownership: { kind: "ownerless" },
            agent: { cwd, model: body.model, thinkingLevel: body.thinking },
            init: async (tx, id) => {
              const text =
                typeof body.content === "string"
                  ? body.content
                  : body.content
                      .filter((part) => part.type === "text")
                      .map((part) => part.text)
                      .join("\n");
              Object.assign(await tx.doc(AlexConversationDoc, id), {
                title:
                  (text.trim().split("\n")[0] ?? "").trim().slice(0, 80) ||
                  "New conversation",
                titleSource: "auto",
                projectId: body.projectId,
                scratch: body.projectId === null,
                settled: false,
                deletedAt: null,
                createdAt: Date.now(),
                requestId: body.requestId,
              });
            },
          },
          BACKGROUND_CONTEXT,
        );
      } catch (error) {
        if (body.projectId === null) await scratch.removeScratch(cwd);
        throw error;
      }
      const id = String(conversation.id);
      try {
        await admit(conversation, {
          type: "input",
          content: body.content,
          requestId: body.requestId,
        });
      } catch (error) {
        await remove(id);
        throw error;
      }
      if (body.projectId) await touch(body.projectId);
      return { conversationId: id };
    });
    creates.set(body.requestId, { at: Date.now(), result });
    try {
      return await result;
    } catch (error) {
      creates.delete(body.requestId);
      throw error;
    }
  }
  async function touch(projectId: string) {
    // Removing a project concurrently must not turn a successful admission into a failed command.
    try {
      await projects.touch(projectId);
    } catch (error) {
      if (!(error instanceof ProjectError) || error.kind !== "not_found")
        throw error;
    }
  }
  async function admit(conversation: Conversation, draft: SubmissionDraft) {
    return conversation.commit(async (tx) => {
      const doc = await tx.doc(AlexConversationDoc, conversation.id);
      if (doc.deletedAt !== null)
        throw new AgentError("deleted", "Conversation was deleted");
      const id = await conversation.submit(tx, draft);
      doc.settled = false;
      return id;
    }, BACKGROUND_CONTEXT);
  }
  return {
    create,
    meta: (id: string) => durable(() => meta(id)),
    list: () => listConversations(agent),
    submit: (id: string, body: SubmitBody) =>
      durable(async () => {
        const conversation = await getConversation(agent, id);
        const submissionId = await admit(conversation, {
          type: "input",
          content: body.content,
          requestId: body.requestId,
          whenBusy: body.mode,
        });
        const doc = await agent
          .get()
          .harness.snapshot(
            AlexConversationDoc,
            conversation.id,
            BACKGROUND_CONTEXT,
          );
        if (doc?.projectId) await touch(doc.projectId);
        return { submissionId: String(submissionId) };
      }),
    withdraw: (id: string, submissionId: string) =>
      durable(async () => {
        const conversation = await getConversation(agent, id);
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
      }),
    abort: (id: string) =>
      durable(async () =>
        (await getConversation(agent, id)).abort(BACKGROUND_CONTEXT),
      ),
    continueRun: (id: string, requestId: string) =>
      durable(async () => {
        const conversation = await getConversation(agent, id);
        return {
          submissionId: String(
            await admit(conversation, { type: "continue", requestId }),
          ),
        };
      }),
    update: (id: string, change: UpdateConversationBody) =>
      durable(async () => {
        const conversation = await getConversation(agent, id);
        if (change.model) await requireModel(change.model);
        // Checks and document writes share the admission line: settle cannot race a new run.
        await conversation.commit(async (tx) => {
          const doc = await tx.doc(AlexConversationDoc, conversation.id);
          const live = await tx.doc(LiveDoc, conversation.id);
          if (doc.deletedAt !== null)
            throw new AgentError("deleted", "Conversation was deleted");
          if (change.settled && live.run)
            throw new AgentError(
              "busy",
              "Stop the conversation before settling it",
            );
          if (change.title !== undefined) {
            doc.title = change.title.trim();
            doc.titleSource = "user";
          }
          if (change.settled !== undefined) doc.settled = change.settled;
          if (change.model !== undefined || change.thinking !== undefined) {
            const state = await tx.doc(AgentDoc, conversation.id);
            if (change.model) state.model = change.model;
            if (change.thinking) state.thinkingLevel = change.thinking;
          }
        }, BACKGROUND_CONTEXT);
        return meta(id);
      }),
    delete: (id: string) => durable(() => remove(id)),
    entries: (id: string, query: EntriesQuery) =>
      durable(async () => {
        const conversation = await getConversation(agent, id);
        if (query.before) decodeId<EntryId>(query.before);
        if (query.after && query.after !== "0") decodeId<EntryId>(query.after);
        if (query.before === "1") return { items: [] };
        const page = await conversation.entries(
          {
            ...(query.before
              ? {
                  maxEntryId: decodeId<EntryId>(
                    String(Number(query.before) - 1),
                  ),
                }
              : {}),
            ...(query.after
              ? {
                  minEntryId: decodeId<EntryId>(
                    String(Number(query.after) + 1),
                  ),
                }
              : {}),
            order: query.after ? "ascending" : "descending",
          },
          query.limit ?? 50,
          undefined,
          BACKGROUND_CONTEXT,
        );
        const last = page.items.at(-1);
        return {
          items: page.items,
          ...(page.next && last ? { next: String(last.id) } : {}),
        };
      }),
  };
}
export type ConversationService = ReturnType<typeof createConversationService>;
