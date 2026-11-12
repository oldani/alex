import { join } from "node:path";
import { openStore, sqliteBackend } from "@earendil-works/chord";
import {
  privateDirectory,
  privateStore,
} from "@earendil-works/chord/app/files";
import type { Context } from "@earendil-works/chord/context";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
export const conversationDirectory = (home: string, id: string) =>
  join(home, "workers", "conversation", id);
export async function openHostStore(dir: string, ctx: Context) {
  await privateDirectory(dir);
  const path = join(dir, "store.sqlite");
  await privateStore(path);
  return openStore(sqliteBackend(await openNodeSqliteDatabase(path)), ctx);
}
