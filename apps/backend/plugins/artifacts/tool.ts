// The agent's artifact tools: one per action, callable directly or through code mode's `artifact` namespace.
// The store they write through lives in `worker.ts`.
import {
  defineExtension,
  defineTool,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "@earendil-works/pi-durable";
import type { CodemodeNamespace } from "@earendil-works/pi-durable/codemode";
import {
  arr,
  int,
  obj,
  opt,
  str,
  type Schema,
} from "@earendil-works/pi-schema";
import { domainError, invalid, forbidden } from "@alex/app/v1";
import type { Context } from "@alex/app/v1/node";
import {
  ARTIFACT_ID,
  MAX_ARTIFACT_BYTES,
  artifactRef,
  artifactVersion,
  type ArtifactDetails,
  type ArtifactRef,
  type ArtifactSummary,
  type ArtifactVersion,
} from "./contract.ts";

export type Edit = { old: string; new: string };
/**
 * Who writes a version: the Durable task running the call, which a recovered task keeps, and the task that made the
 * call when it is nested (a codemode script's; else 0). `callId` is the model's call ID, which other tasks may reuse.
 */
export type Execution = { task: number; owner: number; callId: string };
/** What the tool reaches: the conversation's artifacts in the worker store. */
export type ArtifactStore = {
  list(context: Context): Promise<ArtifactSummary[]>;
  read(
    id: string,
    version: number | undefined,
    context: Context,
  ): Promise<ArtifactVersion>;
  /** The version task `task` wrote, if it already wrote one: a recovered write or edit answers it. */
  receipt(task: number, context: Context): Promise<ArtifactRef | undefined>;
  write(
    input: { id?: string; title?: string; content: string },
    execution: Execution,
    context: Context,
  ): Promise<ArtifactRef>;
  edit(
    id: string,
    edits: readonly Edit[],
    execution: Execution,
    context: Context,
  ): Promise<ArtifactRef>;
  remove(id: string, context: Context): Promise<ArtifactRef>;
};

/** The tools' group in code mode: listed with its description; `describeNamespace("artifact")` gives the rest. */
export const ARTIFACT_NAMESPACE: CodemodeNamespace = {
  name: "artifact",
  prefix: "artifact_",
  description:
    "HTML pages for the owner to look at or interact with: a chart, a tool, a prototype, a visual report. The owner sees each version in the conversation, beside it, or full screen; don't paste the page into your reply. Long text alone isn't a reason for an artifact.",
  instructions: [
    "artifact_write creates a page, or adds the next version of `id`. artifact_edit applies exact replacements to the latest version (each old text must occur exactly once). Every version is kept, and older ones stay visible in the conversation.",
    "`path` copies an .html file's current text from the conversation folder; later changes to the file don't reach the artifact.",
    'A page runs in a sandboxed frame. Make it self-contained: inline CSS and JavaScript, or https CDN links. Forms work, but a submission goes nowhere: handle submit in JavaScript and call event.preventDefault(). Popups and target="_blank" links are blocked; alert and confirm work.',
    "Keep a page under 2 MiB.",
  ].join("\n"),
};

const id = str({ pattern: ARTIFACT_ID });
const edits = arr(obj({ old: str({ minLength: 1 }), new: str() }), {
  minItems: 1,
  maxItems: 100,
});
const writeArgs = obj({
  id: opt(
    str({
      pattern: ARTIFACT_ID,
      description:
        "Adds the next version of this artifact. Without it, a new artifact named from the title.",
    }),
  ),
  title: opt(str({ minLength: 1, maxLength: 200 })),
  content: opt(str({ description: "The whole page" })),
  path: opt(
    str({
      minLength: 1,
      maxLength: 4096,
      description:
        "An .html file relative to the conversation folder, copied instead of content",
    }),
  ),
});
type WriteArgs = {
  id?: string;
  title?: string;
  content?: string;
  path?: string;
};

const isHtmlPath = (path: string) => /\.html?$/i.test(path);

/** A slug of `title` that `taken` doesn't hold: `-2`, `-3`, and so on when it does. */
export function freeId(title: string, taken: (id: string) => boolean) {
  const slug =
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 56)
      .replace(/-+$/, "") || "artifact";
  if (!taken(slug)) return slug;
  for (let n = 2; ; n++) if (!taken(`${slug}-${n}`)) return `${slug}-${n}`;
}

/** Content within bounds: at most `MAX_ARTIFACT_BYTES` of UTF-8. Answers its size. */
export function checkContent(content: string) {
  const bytes = Buffer.byteLength(content, "utf8");
  if (bytes > MAX_ARTIFACT_BYTES)
    throw domainError(
      "artifact_too_large",
      `The artifact is ${bytes} bytes; the limit is ${MAX_ARTIFACT_BYTES} (2 MiB)`,
    );
  return bytes;
}

/** `edits` applied to `text`, all or none: each `old` must occur exactly once, and no two may overlap. */
export function applyEdits(text: string, edits: readonly Edit[]) {
  const problems: string[] = [];
  const ranges: { start: number; end: number; text: string }[] = [];
  edits.forEach((edit, index) => {
    const at = text.indexOf(edit.old);
    if (at < 0) problems.push(`edits[${index}]: old text not found`);
    else if (text.indexOf(edit.old, at + 1) >= 0)
      problems.push(
        `edits[${index}]: old text occurs more than once; include more context`,
      );
    else ranges.push({ start: at, end: at + edit.old.length, text: edit.new });
  });
  if (problems.length) throw invalid("args", problems.join("\n"));
  ranges.sort((a, b) => a.start - b.start);
  for (let index = 1; index < ranges.length; index++)
    if ((ranges[index]?.start ?? 0) < (ranges[index - 1]?.end ?? 0))
      throw invalid("args", "Two edits overlap; merge them into one");
  let next = text;
  for (const range of [...ranges].reverse())
    next = next.slice(0, range.start) + range.text + next.slice(range.end);
  return next;
}

/** Rejects paths that aren't plain relative paths, or that reach into `.git`, as the files plugin does. */
function validPath(path: string) {
  if (
    path.startsWith("/") ||
    path.startsWith("~") ||
    path.includes("\0") ||
    path.includes("\\") ||
    path
      .split("/")
      .some((p) => !p || p === "." || p === ".." || p.toLowerCase() === ".git")
  )
    throw invalid(
      "args",
      "path must be a file path relative to the conversation folder",
    );
}

/** A file's text in the conversation folder, read through the call's execution environment. */
async function readPath(
  api: ToolExecutionApi,
  path: string,
  context: Context,
): Promise<string> {
  validPath(path);
  const env = api.env;
  if (!env) throw new Error("No execution environment");
  const unwrap = <T>(
    result: { ok: true; value: T } | { ok: false; error: Error },
  ) => {
    if (!result.ok) throw invalid("args", `${path}: ${result.error.message}`);
    return result.value;
  };
  const root = unwrap(await env.canonicalPath(env.cwd, context));
  const target = unwrap(
    await env.canonicalPath(
      unwrap(await env.joinPath([root, path], context)),
      context,
    ),
  );
  // Symlinks that leave the folder are refused.
  if (target !== root && !target.startsWith(`${root.replace(/\/$/, "")}/`))
    throw forbidden("File leaves the conversation folder");
  const info = unwrap(await env.fileInfo(target, context));
  if (info.size > MAX_ARTIFACT_BYTES)
    throw domainError(
      "artifact_too_large",
      `${path} is ${info.size} bytes; the limit is ${MAX_ARTIFACT_BYTES} (2 MiB)`,
    );
  return unwrap(await env.readTextFile(target, context));
}

const describe = (a: ArtifactRef) =>
  `"${a.id}" (${a.kind}, "${a.title}") version ${a.version}`;

/** A result naming `artifact`: `details` for the transcript's cards, structured output for scripts. */
function answer(
  artifact: ArtifactRef,
  text: string,
  extra: { content?: string; deleted?: true } = {},
): ToolExecutionResult {
  const { content, deleted } = extra;
  const details: ArtifactDetails = {
    artifact: { ...artifact, ...(deleted ? { deleted } : {}) },
  };
  return {
    output: [{ type: "text", text }],
    structuredOutput: {
      ...artifact,
      ...(content === undefined ? {} : { content }),
    },
    details,
  };
}

/** A failure is an error result with its message. */
function artifactTool<A>(tool: {
  name: string;
  description: string;
  parameters: Schema<A>;
  output: object;
  run: (
    args: A,
    api: ToolExecutionApi,
    context: Context,
  ) => Promise<ToolExecutionResult>;
}) {
  return defineTool({
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
    structuredOutputSchema: tool.output,
    // Reads have no effect; writes and edits find the version their task wrote, so a rerun never writes twice.
    replay: "safe",
    async execute(args, api, context) {
      try {
        return await tool.run(args as A, api, context);
      } catch (error) {
        if (context.abortSignal?.aborted) throw error;
        return {
          output: [
            {
              type: "text" as const,
              text: error instanceof Error ? error.message : String(error),
            },
          ],
          isError: true,
        };
      }
    },
  });
}

/**
 * A write or edit: a recovered task answers what it wrote without reading its inputs again (a copied file may be gone),
 * and the transcript shows the version as soon as it lands.
 */
async function appending(
  store: ArtifactStore,
  verb: string,
  api: ToolExecutionApi,
  context: Context,
  append: (execution: Execution) => Promise<ArtifactRef>,
) {
  const artifact =
    (await store.receipt(api.taskId, context)) ??
    (await append({
      task: api.taskId,
      owner: (await api.getTask(api.taskId, context))?.owner ?? 0,
      callId: api.callId,
    }));
  const result = answer(artifact, `${verb} artifact ${describe(artifact)}.`);
  if (result.details !== undefined) await api.details(result.details, context);
  return result;
}

export function createArtifactExtension(store: ArtifactStore) {
  return defineExtension({
    name: "alex.artifacts",
    tools: [
      artifactTool<WriteArgs>({
        name: "artifact_write",
        description:
          "Shows an HTML chart, prototype, or visual report in the conversation. Creates a new artifact (its id made from the title) or the next version of `id`. Give exactly one of content or path, up to 2 MiB. The page runs in a sandboxed frame: handle form submissions in JavaScript; navigation on submit and popups are blocked. Return a short reply rather than pasting the page.",
        parameters: writeArgs,
        output: artifactRef,
        run: (args, api, context) =>
          appending(store, "Wrote", api, context, async (execution) => {
            if ((args.content === undefined) === (args.path === undefined))
              throw invalid("args", "Give exactly one of content or path");
            if (args.path !== undefined && !isHtmlPath(args.path))
              throw invalid("args", "path must name an .html file");
            const content =
              args.path === undefined
                ? (args.content ?? "")
                : await readPath(api, args.path, context);
            const title =
              args.title ??
              args.path
                ?.split("/")
                .at(-1)
                ?.replace(/\.[^.]+$/, "");
            return store.write(
              {
                ...(args.id === undefined ? {} : { id: args.id }),
                ...(title ? { title } : {}),
                content,
              },
              execution,
              context,
            );
          }),
      }),
      artifactTool<{ id: string; edits: Edit[] }>({
        name: "artifact_edit",
        description:
          "Edits an artifact's latest version by exact replacements (each `old` occurring exactly once, none overlapping) into a new version. Returns the version.",
        parameters: obj({ id, edits }),
        output: artifactRef,
        run: (args, api, context) =>
          appending(store, "Edited", api, context, (execution) =>
            store.edit(args.id, args.edits, execution, context),
          ),
      }),
      artifactTool<{ id: string; version?: number }>({
        name: "artifact_read",
        description: "An artifact's content: its latest version, or `version`.",
        parameters: obj({ id, version: opt(int({ minimum: 1 })) }),
        // Markdown artifacts from before HTML only still read.
        output: artifactVersion,
        run: async (args, _api, context) => {
          const { content, ...artifact } = await store.read(
            args.id,
            args.version,
            context,
          );
          return answer(
            artifact,
            `Artifact ${describe(artifact)}:\n\n${content}`,
            { content },
          );
        },
      }),
      artifactTool<Record<string, never>>({
        name: "artifact_list",
        description:
          "The conversation's artifacts (id, kind, title, latest version), the newest first.",
        parameters: obj({}),
        output: obj({ artifacts: arr(artifactRef) }),
        run: async (_args, _api, context) => {
          const artifacts = (await store.list(context))
            .filter((a) => !a.deleted)
            .map(({ id, kind, title, version }) => ({
              id,
              kind,
              title,
              version,
            }));
          return {
            output: [
              {
                type: "text",
                text: artifacts.length
                  ? artifacts
                      .map(
                        (a) =>
                          `- ${a.id} (${a.kind}, v${a.version}): ${a.title}`,
                      )
                      .join("\n")
                  : "No artifacts.",
              },
            ],
            structuredOutput: { artifacts },
          };
        },
      }),
      artifactTool<{ id: string }>({
        name: "artifact_delete",
        description:
          "Deletes an artifact. Its versions stay, so the conversation's cards say it was deleted; writing to its id again brings it back.",
        parameters: obj({ id }),
        output: artifactRef,
        run: async (args, _api, context) => {
          const removed = await store.remove(args.id, context);
          return answer(removed, `Deleted artifact "${removed.id}".`, {
            deleted: true,
          });
        },
      }),
    ],
  });
}
