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
import { Extensions } from "@alex/app/v1/worker";
import { hook, ToolTask } from "@earendil-works/pi-durable";
import {
  ArtifactData,
  ConversationArtifacts,
  type ArtifactKind,
  type ArtifactSummary,
} from "./contract.ts";
import { Artifacts, ArtifactVersions } from "./tables.ts";
import {
  applyEdits,
  checkContent,
  createArtifactExtension,
  freeId,
  type ArtifactDetails,
  type ArtifactRef,
  type ArtifactStore,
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
    const byCall = (callId: string) =>
      query(ArtifactVersions).where((r) => eq(r.callId, callId));
    /** What a replayed call wrote before, if it did. */
    type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
    async function replayed(tx: Tx, callId: string) {
      const [row] = (await tx.page(versions, byCall(callId), 1)).items;
      if (!row) return undefined;
      const artifact = await tx.get(artifacts, { id: row.id });
      return artifact && refOf(artifact, row.version);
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
      write(input, context) {
        const bytes = checkContent(input.content);
        return self.tx(async (tx) => {
          const again = await replayed(tx, input.callId);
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
          const kind = "html";
          const title = input.title ?? row?.title;
          if (!title) throw invalid("args", "A new artifact needs a title");
          const version = (row?.latest ?? 0) + 1;
          const now = Date.now();
          const next: Row = {
            id,
            kind,
            title,
            latest: version,
            createdAt: row?.createdAt ?? now,
            updatedAt: now,
            deleted: false,
          };
          tx.put(versions, {
            id,
            version,
            content: input.content,
            bytes,
            callId: input.callId,
            at: now,
          });
          tx.put(artifacts, next);
          return refOf(next);
        }, context);
      },
      edit(id, edits, callId, context) {
        return self.tx(async (tx) => {
          const again = await replayed(tx, callId);
          if (again) return again;
          const row = await tx.get(artifacts, { id });
          if (!row || row.deleted) throw notFound(id);
          if (row.kind !== "html") throw markdownReadOnly(id);
          const current = await tx.get(versions, { id, version: row.latest });
          if (!current) throw notFound(id);
          const content = applyEdits(current.content, edits);
          const bytes = checkContent(content);
          const version = row.latest + 1;
          const now = Date.now();
          tx.put(versions, { id, version, content, bytes, callId, at: now });
          tx.update(artifacts, { id }, { latest: version, updatedAt: now });
          return refOf({ ...row, latest: version });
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
    self.contribute(Extensions, {
      "alex.artifacts": {
        ...extension,
        hooks: [
          hook(ToolTask, {
            // Codemode keeps no nested results: its card finds each artifact a script wrote through the call's details.
            async afterTool(call, result, _api, context) {
              const calls = codemodeCalls(result.details);
              if (call.name !== "codemode" || call.parent || !calls)
                return result;
              const withArtifacts = await Promise.all(
                calls.map(async (nested) => {
                  if (nested.name !== "artifact" || nested.status !== "ok")
                    return nested;
                  const [row] = (
                    await versions.page(
                      byCall(`${call.id}/c${nested.id}`),
                      1,
                      context,
                    )
                  ).items;
                  const artifact =
                    row && (await artifacts.get({ id: row.id }, context));
                  if (!row || !artifact) return nested;
                  const details: ArtifactDetails = {
                    artifact: refOf(artifact, row.version),
                  };
                  return { ...nested, details };
                }),
              );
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
