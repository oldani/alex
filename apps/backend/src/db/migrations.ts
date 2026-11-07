import type { SqliteMigration } from "@earendil-works/chord/sqlite";
export const migrations: readonly SqliteMigration[] = [
  {
    version: 1,
    statements: [
      "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
      "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)",
    ],
  },
  {
    version: 2,
    statements: [
      "CREATE TABLE credentials (provider_id TEXT PRIMARY KEY, type TEXT NOT NULL CHECK (type IN ('api_key', 'oauth')), value TEXT NOT NULL, updated_at INTEGER NOT NULL)",
    ],
  },
  {
    version: 3,
    statements: [
      "CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('git', 'folder')), git_root TEXT, trusted INTEGER, created_at INTEGER NOT NULL, last_used_at INTEGER)",
    ],
  },
];
