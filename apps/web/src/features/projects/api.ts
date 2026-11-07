import { api } from "@/lib/api";
import { projectValidator, listingValidator, gitValidator } from "./schemas";
export async function addProject(path: string) {
  const value = await api<unknown>("POST", "/api/projects", { path });
  if (!projectValidator.check(value))
    throw new Error("Invalid project response");
  return value;
}
export async function renameProject(id: string, name: string) {
  const value = await api<unknown>(
    "PATCH",
    `/api/projects/${encodeURIComponent(id)}`,
    { name },
  );
  if (!projectValidator.check(value))
    throw new Error("Invalid project response");
  return value;
}
export const removeProject = (id: string) =>
  api<void>("DELETE", `/api/projects/${encodeURIComponent(id)}`);
export async function listDirectories(
  path: string | undefined,
  signal: AbortSignal,
) {
  const value = await api<unknown>(
    "GET",
    `/api/fs/directories${path ? `?path=${encodeURIComponent(path)}` : ""}`,
    undefined,
    signal,
  );
  if (!listingValidator.check(value))
    throw new Error("Invalid directory listing");
  return value;
}
export async function gitStatus(id: string, signal: AbortSignal) {
  const value = await api<unknown>(
    "GET",
    `/api/projects/${encodeURIComponent(id)}/git`,
    undefined,
    signal,
  );
  if (!gitValidator.check(value)) throw new Error("Invalid git status");
  return value;
}
