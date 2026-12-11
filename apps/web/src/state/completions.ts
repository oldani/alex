import type { FileSuggestion } from "@alex/app/v1";
import type { ResourceSummary } from "@plugins/resources/contract";
import { createSignal } from "solid-js";
import type { AppData } from "@/data/app-data";
import type { ResourceSource } from "@/data/resources";

export type SlashItem = {
  /** What follows the `/`. */
  name: string;
  description: string;
  argumentHint?: string;
  /** A `command` runs in the page; templates and skills expand on the backend. */
  kind: "command" | "template" | "skill";
};

/** Alex's own commands, offered in a conversation. */
const BUILT_IN: SlashItem[] = [
  {
    name: "tree",
    description: "Pick a message to continue from",
    kind: "command",
  },
  {
    name: "review",
    description: "Review this conversation's changes in a new conversation",
    argumentHint:
      "[uncommitted | commit <ref> | range <from>[..<to>] | branch <base>] [instructions]",
    kind: "command",
  },
];

/** The `/` list for `query`: built-in commands, templates, then skills; prefix matches before other matches. */
export function slashItems(
  query: string,
  resources: ResourceSummary | undefined,
  conversation: boolean,
): SlashItem[] {
  const all: SlashItem[] = [
    ...(conversation ? BUILT_IN : []),
    ...(resources?.templates ?? []).map((template) => ({
      name: template.name,
      description: template.description,
      ...(template.argumentHint ? { argumentHint: template.argumentHint } : {}),
      kind: "template" as const,
    })),
    ...(resources?.skills ?? []).map((skill) => ({
      name: `skill:${skill.name}`,
      description: skill.description,
      kind: "skill" as const,
    })),
  ];
  const needle = query.toLowerCase();
  const starts = (item: SlashItem) =>
    item.name.toLowerCase().startsWith(needle);
  return [
    ...all.filter(starts),
    ...all.filter(
      (item) => !starts(item) && item.name.toLowerCase().includes(needle),
    ),
  ];
}

/** An `@` reference as pi writes it: quoted when the path has a space; a folder keeps its slash to go on typing. */
export function fileReference(file: FileSuggestion) {
  const path =
    file.kind === "directory" ? `${file.path.replace(/\/$/, "")}/` : file.path;
  const body = /\s/.test(path) ? `"${path}"` : path;
  return file.kind === "directory" ? `@${body}` : `@${body} `;
}

/** What the composer completes: `/` commands and `@` files for the conversation, or the draft's project. */
export type Completions = {
  slash(query: string): SlashItem[];
  /** `complete`: the folder's walk is over; until then, asking again finds more. */
  files(
    query: string,
    signal: AbortSignal,
  ): Promise<{ items: FileSuggestion[]; complete: boolean }>;
  /** Reads the resources again, as when the composer gains focus. */
  refresh(): void;
};

export function createCompletions(
  data: AppData,
  source: () => ResourceSource | undefined,
): Completions {
  const [resources, setResources] = createSignal<
    { key: string; value: ResourceSummary } | undefined
  >(undefined);
  const key = () => JSON.stringify(source() ?? null);
  let asking: AbortController | undefined;
  return {
    slash(query) {
      const current = resources();
      const value = current?.key === key() ? current.value : undefined;
      const from = source();
      return slashItems(query, value, !!from && "conversation" in from);
    },
    async files(query, signal) {
      const from = source();
      const found = from && data.resources.files(from, query, signal);
      return found ? await found : { items: [], complete: true };
    },
    refresh() {
      const from = source();
      if (!from) return;
      asking?.abort();
      const controller = (asking = new AbortController());
      const at = key();
      data.resources.list(from, controller.signal).then(
        (value) => {
          if (!controller.signal.aborted) setResources({ key: at, value });
        },
        () => {},
      );
    },
  };
}
