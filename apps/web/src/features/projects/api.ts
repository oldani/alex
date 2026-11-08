import { api } from "@/lib/api";
import { projectValidator, listingValidator, gitValidator } from "./schemas";

type Validator<T> = { check(value: unknown): value is T };
async function checked<T>(
  validator: Validator<T>,
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
) {
  const value = await api<unknown>(method, path, body, signal);
  if (!validator.check(value)) throw new Error("Unexpected server response");
  return value;
}
const projectPath = (id: string) => `/api/projects/${encodeURIComponent(id)}`;

export const addProject = (path: string) =>
  checked(projectValidator, "POST", "/api/projects", { path });
export const renameProject = (id: string, name: string) =>
  checked(projectValidator, "PATCH", projectPath(id), { name });
export const removeProject = (id: string) =>
  api<void>("DELETE", projectPath(id));
export const listDirectories = (
  path: string | undefined,
  signal: AbortSignal,
) =>
  checked(
    listingValidator,
    "GET",
    `/api/fs/directories${path ? `?path=${encodeURIComponent(path)}` : ""}`,
    undefined,
    signal,
  );
export const gitStatus = (id: string, signal: AbortSignal) =>
  checked(gitValidator, "GET", `${projectPath(id)}/git`, undefined, signal);
