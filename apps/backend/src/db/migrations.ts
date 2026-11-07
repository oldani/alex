import type { SqliteMigration } from "@earendil-works/chord/sqlite";
export const migrations: readonly SqliteMigration[] = [
  {
    version: 1,
    statements: [
      "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
      "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)",
    ],
  },
];
