import { chmod } from "node:fs/promises";
import { join } from "node:path";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import { applySqliteMigrations } from "@earendil-works/chord/sqlite";
import { migrations } from "./migrations.js";
export async function openAlexDb(home: string) {
  const path = join(home, "alex.sqlite");
  const db = await openNodeSqliteDatabase(path);
  try {
    await chmod(path, 0o600);
    await applySqliteMigrations(db, migrations, { table: "migrations" });
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}
