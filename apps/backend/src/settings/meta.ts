import type { SqliteDatabase } from "@earendil-works/chord/sqlite";
export function createMetaStore(db: SqliteDatabase) {
  return {
    async getMeta(key: string) {
      return (
        await db.get<{ value: string }>(
          "SELECT value FROM meta WHERE key = ?",
          key,
        )
      )?.value;
    },
    async setMeta(key: string, value: string) {
      await db.run(
        "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        key,
        value,
      );
    },
  };
}
