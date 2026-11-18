import {
  defineFacet,
  domainError,
  eq,
  invalid,
  ownerMethods,
  query,
  requireOwner,
} from "@alex/app/v1";
import type { Context } from "@alex/app/v1/node";
import { CodemodeNamespaces, Extensions } from "@alex/app/v1/worker";
import { hook, ToolTask } from "@earendil-works/pi-durable";
import {
  ArtifactData,
  ConversationArtifacts,
  type ArtifactDetails,
  type ArtifactKind,
  type ArtifactRef,
  type ArtifactSummary,
} from "./contract.ts";
import { Artifacts, ArtifactVersions } from "./tables.ts";
import {
  applyEdits,
  checkContent,
  ARTIFACT_NAMESPACE,
  createArtifactExtension,
  freeId,
  type ArtifactStore,
  type Execution,
} from "./tool.ts";

type Row = {
  id: string;
  kind: string;
  title: string;
  latest: number;
  createdAt: number;
  updatedAt: number;
  deleted: boolean;
};
const notFound = (id: string) =>
  domainError("artifact_not_found", `No artifact "${id}"`);
/** Markdown artifacts came before HTML-only: they still read, list, and delete. */
const markdownReadOnly = (id: string) =>
  invalid(
    "args",
    `Artifact "${id}" is Markdown, which is read-only; write a new HTML artifact instead`,
  );
// Rows are only written as `ArtifactKind`.
const kindOf = (row: Row) => row.kind as ArtifactKind;
const refOf = (row: Row, version = row.latest): ArtifactRef => ({
  id: row.id,
  kind: kindOf(row),
  title: row.title,
  version,
});
const summaryOf = (row: Row): ArtifactSummary => ({
  id: row.id,
  kind: kindOf(row),
  title: row.title,
  version: row.latest,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  deleted: row.deleted,
});
type NestedCall = { id: number; name: string; status: string };
function codemodeCalls(details: unknown): NestedCall[] | undefined {
  if (!details || typeof details !== "object") return undefined;
  const calls = (details as { calls?: unknown }).calls;
  return Array.isArray(calls) ? (calls as NestedCall[]) : undefined;
}

export default defineFacet((host) => {
  host.serve(ArtifactData, (_, self) => {
    const artifacts = self.table(Artifacts);
    const versions = self.table(ArtifactVersions);
    const listing = self.query(
      artifacts,
      query(Artifacts).orderBy((r) => r.updatedAt, "desc"),
      1000,
    );
    type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
    const byTask = (task: number) =>
      query(ArtifactVersions).where((r) => eq(r.task, task));
    /** The version task `task` wrote, if any. Version 1 rows have task 0, which no task has. */
    async function receipt(
      read: Pick<Tx, "get" | "page"> | null,
      task: number,
      context: Context,
    ) {
      const [row] = read
        ? (await read.page(versions, byTask(task), 1)).items
        : (await versions.page(byTask(task), 1, context)).items;
      if (!row) return undefined;
      const artifact = read
        ? await read.get(artifacts, { id: row.id })
        : await artifacts.get({ id: row.id }, context);
      return artifact && refOf(artifact, row.version);
    }
    /** Writes `artifact`'s next version: its row, and the artifact advanced to it. */
    function append(
      tx: Tx,
      artifact: Row,
      content: string,
      execution: Execution,
    ): ArtifactRef {
      const bytes = checkContent(content);
      const now = Date.now();
      const next: Row = {
        ...artifact,
        latest: artifact.latest + 1,
        updatedAt: now,
        deleted: false,
      };
      tx.put(versions, {
        id: artifact.id,
        version: next.latest,
        content,
        bytes,
        callId: execution.callId,
        task: execution.task,
        owner: execution.owner,
        at: now,
      });
      tx.put(artifacts, next);
      return refOf(next);
    }
    async function live(id: string, context: Context) {
      const row = await artifacts.get({ id }, context);
      if (!row || row.deleted) throw notFound(id);
      return row;
    }
    const store: ArtifactStore = {
      list: async () => listing.value.map(summaryOf),
      async read(id, version, context) {
        const row = await live(id, context);
        const wanted = version ?? row.latest;
        const stored = await versions.get({ id, version: wanted }, context);
        if (!stored)
          throw domainError(
            "artifact_not_found",
            `Artifact "${id}" has no version ${wanted}; the latest is ${row.latest}`,
          );
        return { ...refOf(row, wanted), content: stored.content };
      },
      receipt: (task, context) => receipt(null, task, context),
      write(input, execution, context) {
        checkContent(input.content);
        return self.tx(async (tx) => {
          // Checked again in the transaction: two attempts of one task never both append.
          const again = await receipt(tx, execution.task, context);
          if (again) return again;
          let id = input.id;
          if (id === undefined) {
            if (!input.title)
              throw invalid("args", "A new artifact needs a title");
            const taken = new Set<string>();
            // A slug, then `-2`, `-3`…: each candidate is checked in the transaction.
            for (;;) {
              const candidate = freeId(input.title, (slug) => taken.has(slug));
              if (!(await tx.get(artifacts, { id: candidate }))) {
                id = candidate;
                break;
              }
              taken.add(candidate);
            }
          }
          const row = await tx.get(artifacts, { id });
          if (row && row.kind !== "html") throw markdownReadOnly(id);
          const title = input.title ?? row?.title;
          if (!title) throw invalid("args", "A new artifact needs a title");
          const now = Date.now();
          const artifact: Row = row
            ? { ...row, title }
            : {
                id,
                kind: "html",
                title,
                latest: 0,
                createdAt: now,
                updatedAt: now,
                deleted: false,
              };
          return append(tx, artifact, input.content, execution);
        }, context);
      },
      edit(id, edits, execution, context) {
        return self.tx(async (tx) => {
          const again = await receipt(tx, execution.task, context);
          if (again) return again;
          const row = await tx.get(artifacts, { id });
          if (!row || row.deleted) throw notFound(id);
          if (row.kind !== "html") throw markdownReadOnly(id);
          const current = await tx.get(versions, { id, version: row.latest });
          if (!current) throw notFound(id);
          return append(tx, row, applyEdits(current.content, edits), execution);
        }, context);
      },
      remove(id, context) {
        return self.tx(async (tx) => {
          const row = await tx.get(artifacts, { id });
          if (!row) throw notFound(id);
          // The versions stay: cards that showed them say the artifact was deleted.
          if (!row.deleted)
            tx.update(
              artifacts,
              { id },
              { deleted: true, updatedAt: Date.now() },
            );
          return refOf(row);
        }, context);
      },
    };
    const extension = createArtifactExtension(store);
    self.contribute(CodemodeNamespaces, { artifact: ARTIFACT_NAMESPACE });
    self.contribute(Extensions, {
      "alex.artifacts": {
        ...extension,
        hooks: [
          hook(ToolTask, {
            // Codemode keeps no nested results: its card finds each artifact a script wrote through the call's details.
            async afterTool(call, result, api, context) {
              const calls = codemodeCalls(result.details);
              if (call.name !== "codemode" || call.parent || !calls)
                return result;
              // The versions this script's own nested calls wrote, by call ID: another task may reuse its call ID.
              const written = new Map<string, ArtifactDetails>();
              const owned = query(ArtifactVersions).where((r) =>
                eq(r.owner, api.taskId),
              );
              for await (const row of versions.rows(owned, context)) {
                const artifact = await artifacts.get({ id: row.id }, context);
                if (artifact)
                  written.set(row.callId, {
                    artifact: refOf(artifact, row.version),
                  });
              }
              if (!written.size) return result;
              const withArtifacts = calls.map((nested) => {
                // Only artifact_write and artifact_edit write versions.
                const details = written.get(`${call.id}/c${nested.id}`);
                return details ? { ...nested, details } : nested;
              });
              return {
                ...result,
                details: {
                  ...(result.details as object),
                  calls: withArtifacts,
                },
              };
            },
          }),
        ],
      },
    });
    return {
      artifacts: self.derive([listing], ([rows]) => rows.map(summaryOf)),
      read: ({ id, version }, ctx) => store.read(id, version, ctx),
    };
  });
  host.serve(ConversationArtifacts, (_, principal, self) => {
    requireOwner(principal);
    const data = self.get(ArtifactData, {});
    return {
      variant: "owner",
      members: {
        artifacts: data.artifacts,
        ...ownerMethods(data, ["read"]),
      },
    };
  });
});
