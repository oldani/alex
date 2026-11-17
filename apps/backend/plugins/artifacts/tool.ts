// The agent's `artifact` tool: one tool with an `action`, so it costs few prompt tokens and codemode scripts call it as
// `tools.artifact(...)`. The store it writes through lives in `worker.ts`.
import {
  defineExtension,
  defineTool,
  section,
  type ToolExecutionApi,
} from "@earendil-works/pi-durable";
import {
  arr,
  int,
  obj,
  oneOf,
  opt,
  str,
  union,
  type Static,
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
import { FRAME_HOSTS } from "./frame.ts";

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

const PROMPT = `Use the artifact tool for an HTML page the owner will look at or interact with: a chart, a tool, a prototype, a visual report. Answer in your reply as usual; long text alone isn't a reason for an artifact.
- write creates a page (a title, and content or a path to an .html file); write with an id adds its next version. edit applies exact replacements to the latest version (each old text must occur exactly once). Every version is kept, and older ones stay visible in the conversation.
- path copies a file's current text from the conversation folder; later changes to the file don't reach the artifact.
- The owner sees each written version in the conversation, beside it, or full screen. Don't paste the content into your reply.
- The page runs in a sandboxed frame. Make it self-contained: inline CSS, JavaScript, and data. It may load libraries only from ${FRAME_HOSTS.libraries.map((host) => host.replace("https://", "")).join(", ")}, and fonts from Google Fonts; every other request is blocked, fetch included.
- Forms work, but a submission goes nowhere: handle submit in JavaScript and call event.preventDefault(). Popups and target="_blank" links are blocked; alert and confirm work.
- Keep an artifact under 2 MiB.`;

const parameters = obj({
  action: oneOf(["write", "edit", "read", "list", "delete"], {
    description: "What to do",
  }),
  id: opt(
    str({
      pattern: ARTIFACT_ID,
      description:
        "The artifact. write without an id creates one, named from the title.",
    }),
  ),
  title: opt(str({ minLength: 1, maxLength: 200 })),
  content: opt(str({ description: "write: the whole text" })),
  path: opt(
    str({
      minLength: 1,
      maxLength: 4096,
      description:
        "write: a file relative to the conversation folder to copy instead of content",
    }),
  ),
  edits: opt(
    arr(obj({ old: str({ minLength: 1 }), new: str() }), {
      minItems: 1,
      maxItems: 100,
      description: "edit: exact replacements in the latest version",
    }),
  ),
  version: opt(int({ minimum: 1, description: "read: default the latest" })),
});
type Args = Static<typeof parameters>;
// Markdown artifacts from before HTML only still read and list.
const output = union([
  artifactRef,
  artifactVersion,
  obj({ artifacts: arr(artifactRef) }),
]);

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

async function run(
  store: ArtifactStore,
  args: Args,
  api: ToolExecutionApi,
  context: Context,
) {
  const result = (
    artifact: ArtifactRef,
    text: string,
    extra: { content?: string; deleted?: true } = {},
  ) => {
    const { content, deleted } = extra;
    const details: ArtifactDetails = {
      artifact: { ...artifact, ...(deleted ? { deleted } : {}) },
    };
    return {
      output: [{ type: "text" as const, text }],
      structuredOutput: {
        ...artifact,
        ...(content === undefined ? {} : { content }),
      },
      details,
    };
  };
  const requireId = () => {
    if (!args.id) throw invalid("args", `${args.action} needs an id`);
    return args.id;
  };
  /** A recovered write or edit answers what it wrote, without reading its inputs again: the file may be gone. */
  const recovered = async (verb: string) => {
    const receipt = await store.receipt(api.taskId, context);
    return receipt && result(receipt, `${verb} artifact ${describe(receipt)}.`);
  };
  const execution = async (): Promise<Execution> => ({
    task: api.taskId,
    owner: (await api.getTask(api.taskId, context))?.owner ?? 0,
    callId: api.callId,
  });
  switch (args.action) {
    case "write": {
      const again = await recovered("Wrote");
      if (again) return again;
      if ((args.content === undefined) === (args.path === undefined))
        throw invalid("args", "write needs exactly one of content or path");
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
      const written = await store.write(
        {
          ...(args.id === undefined ? {} : { id: args.id }),
          ...(title ? { title } : {}),
          content,
        },
        await execution(),
        context,
      );
      return result(written, `Wrote artifact ${describe(written)}.`);
    }
    case "edit": {
      const again = await recovered("Edited");
      if (again) return again;
      if (!args.edits) throw invalid("args", "edit needs edits");
      const edited = await store.edit(
        requireId(),
        args.edits,
        await execution(),
        context,
      );
      return result(edited, `Edited artifact ${describe(edited)}.`);
    }
    case "read": {
      const read = await store.read(requireId(), args.version, context);
      const { content, ...artifact } = read;
      return result(artifact, `Artifact ${describe(artifact)}:\n\n${content}`, {
        content,
      });
    }
    case "list": {
      const artifacts = (await store.list(context))
        .filter((a) => !a.deleted)
        .map(({ id, kind, title, version }) => ({ id, kind, title, version }));
      return {
        output: [
          {
            type: "text" as const,
            text: artifacts.length
              ? artifacts
                  .map(
                    (a) => `- ${a.id} (${a.kind}, v${a.version}): ${a.title}`,
                  )
                  .join("\n")
              : "No artifacts.",
          },
        ],
        structuredOutput: { artifacts },
      };
    }
    case "delete": {
      const removed = await store.remove(requireId(), context);
      return result(removed, `Deleted artifact "${removed.id}".`, {
        deleted: true,
      });
    }
  }
}

export function createArtifactExtension(store: ArtifactStore) {
  return defineExtension({
    name: "alex.artifacts",
    sections: [section("artifacts", () => PROMPT)],
    tools: [
      defineTool({
        name: "artifact",
        description:
          "Write, edit, read, list, or delete the conversation's artifacts: HTML pages the owner sees in the conversation, beside it, or full screen. Every version is kept.",
        parameters,
        structuredOutputSchema: output,
        // A recovered task finds the version it wrote, so it never writes a second one.
        replay: "safe",
        async execute(args, api, context) {
          try {
            const answer = await run(store, args, api, context);
            // A running script's card shows each write as soon as it lands.
            if (
              (args.action === "write" || args.action === "edit") &&
              "details" in answer
            )
              await api.details(answer.details, context);
            return answer;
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
      }),
    ],
  });
}
