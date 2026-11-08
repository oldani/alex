import type {
  Equals,
  ExpandCommandResult,
  FileSearchResult,
  ResourceSource,
  Resources,
} from "@alex/protocol";
import {
  arr,
  bool,
  compile,
  num,
  obj,
  oneOf,
  opt,
  str,
  type Static,
} from "@earendil-works/pi-schema";
import { api } from "@/lib/api";

const scope = oneOf(["global", "project"]);
const filesSchema = obj({
  items: arr(obj({ path: str(), kind: oneOf(["file", "directory"]) })),
  truncated: bool(),
});
const resourcesSchema = obj({
  contextFiles: arr(
    obj({ path: str(), displayPath: str(), scope, bytes: num() }),
  ),
  skills: arr(
    obj({
      name: str(),
      description: str(),
      path: str(),
      scope,
      modelInvocable: bool(),
    }),
  ),
  templates: arr(
    obj({
      name: str(),
      description: str(),
      argumentHint: opt(str()),
      scope,
    }),
  ),
  diagnostics: arr(obj({ path: str(), message: str() })),
});
const expandedSchema = obj({ text: str() });
true satisfies Equals<Static<typeof filesSchema>, FileSearchResult>;
true satisfies Equals<Static<typeof resourcesSchema>, Resources>;
true satisfies Equals<Static<typeof expandedSchema>, ExpandCommandResult>;
const files = compile(filesSchema);
const resources = compile(resourcesSchema);
const expanded = compile(expandedSchema);

async function checked<T>(
  validator: { check(value: unknown): value is T },
  request: Promise<unknown>,
) {
  const value = await request;
  if (!validator.check(value)) throw new Error("Unexpected server response");
  return value;
}
const sourceQuery = (source: ResourceSource) =>
  "conversationId" in source
    ? `conversationId=${encodeURIComponent(source.conversationId)}`
    : "projectId" in source
      ? `projectId=${encodeURIComponent(source.projectId)}`
      : "";

/** `null` for a source without files to search (no project yet). */
export function searchFiles(
  source: ResourceSource,
  query: string,
  signal: AbortSignal,
) {
  const base =
    "conversationId" in source
      ? `/api/conversations/${encodeURIComponent(source.conversationId)}`
      : "projectId" in source
        ? `/api/projects/${encodeURIComponent(source.projectId)}`
        : null;
  if (!base) return null;
  return checked(
    files,
    api(
      "GET",
      `${base}/files?q=${encodeURIComponent(query)}`,
      undefined,
      signal,
    ),
  );
}
export const getResources = (source: ResourceSource, signal: AbortSignal) =>
  checked(
    resources,
    api("GET", `/api/resources?${sourceQuery(source)}`, undefined, signal),
  );
export const expandCommand = (source: ResourceSource, text: string) =>
  checked(
    expanded,
    api("POST", "/api/commands/expand", { ...source, text }),
  ).then((value) => value.text);
