// Adapted from pi/apps/p2/plugins/search/db.ts (MIT).
// The message index (SQLite FTS5): user and assistant text, and a catch-up cursor per branch.
import { randomUUID } from "node:crypto";
import { chmodSync, closeSync, openSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { ConversationId } from "@alex/app/v1";
import type { IndexedMessage, MessageHit } from "./contract.ts";

/** Bump when the schema or what is indexed changes: the index is dropped, and workers catch up from 0. */
export const SCHEMA_VERSION = 3;
/** Snippet markers around a match: control characters, never in indexed text, split by the page (never HTML). */
export const MARK_START = "\u0002";
export const MARK_END = "\u0003";
/** The most message hits a search answers; one more tells there are more. */
export const MESSAGE_LIMIT = 40;

const MARKERS = new RegExp(`[${MARK_START}${MARK_END}]`, "g");

export class SearchDb {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    // Created private before SQLite opens it; WAL files take the database's mode.
    closeSync(openSync(path, "a", 0o600));
    chmodSync(path, 0o600);
    this.#db = new DatabaseSync(path);
    this.#db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;");
    const version = Number(
      this.#db.prepare("PRAGMA user_version").get()?.user_version ?? 0,
    );
    // Derived data: another version is dropped, and every branch's cursor starts again at 0.
    if (version !== SCHEMA_VERSION) this.#drop();
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        rowid INTEGER PRIMARY KEY, conversation TEXT NOT NULL, entryId INTEGER NOT NULL, branch INTEGER NOT NULL,
        role TEXT NOT NULL, timestamp INTEGER NOT NULL, text TEXT NOT NULL,
        UNIQUE(conversation, entryId)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS cursors (
        conversation TEXT NOT NULL, branch INTEGER NOT NULL, through INTEGER NOT NULL,
        PRIMARY KEY(conversation, branch)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      CREATE VIRTUAL TABLE IF NOT EXISTS message_search USING fts5(text, content='messages', content_rowid='rowid');
      CREATE TRIGGER IF NOT EXISTS messages_insert AFTER INSERT ON messages BEGIN
        INSERT INTO message_search(rowid, text) VALUES (new.rowid, new.text);
      END;
      CREATE TRIGGER IF NOT EXISTS messages_delete AFTER DELETE ON messages BEGIN
        INSERT INTO message_search(message_search, rowid, text) VALUES ('delete', old.rowid, old.text);
      END;
      PRAGMA user_version=${SCHEMA_VERSION};
    `);
    this.#db
      .prepare(
        "INSERT INTO meta(key, value) VALUES('epoch', ?) ON CONFLICT DO NOTHING",
      )
      .run(randomUUID());
  }

  /**
   * Changes whenever the index is cleared: a batch of an older epoch (a catch-up that began before) is refused, so it
   * never moves a fresh cursor past entries it did not send.
   */
  get epoch(): string {
    return String(
      this.#db.prepare("SELECT value FROM meta WHERE key='epoch'").get()?.value,
    );
  }

  #drop() {
    this.#db.exec(`
      DROP TRIGGER IF EXISTS messages_insert; DROP TRIGGER IF EXISTS messages_delete;
      DROP TABLE IF EXISTS message_search; DROP TABLE IF EXISTS messages; DROP TABLE IF EXISTS cursors; DROP TABLE IF EXISTS meta;
    `);
  }

  #transaction(fn: () => void) {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      fn();
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  /** The entry ID up to which each of `conversation`'s branches is indexed (a branch not listed: nothing). */
  cursors(conversation: string): { branch: number; through: number }[] {
    return this.#db
      .prepare("SELECT branch, through FROM cursors WHERE conversation=?")
      .all(conversation)
      .map((row) => ({
        branch: Number(row.branch),
        through: Number(row.through),
      }));
  }

  /**
   * Inserts a branch's messages (an entry already indexed is kept) and advances its cursor, atomically; refuses
   * (`false`) a batch of another epoch.
   */
  index(
    conversation: string,
    branch: number,
    epoch: string,
    messages: readonly IndexedMessage[],
    through: number,
  ): boolean {
    if (epoch !== this.epoch) return false;
    this.#transaction(() => {
      const insert = this.#db.prepare(
        `INSERT INTO messages (conversation, entryId, branch, role, timestamp, text) VALUES (?,?,?,?,?,?)
         ON CONFLICT(conversation, entryId) DO NOTHING`,
      );
      for (const message of messages)
        insert.run(
          conversation,
          message.entryId,
          branch,
          message.role,
          message.timestamp,
          message.text.replace(MARKERS, ""),
        );
      this.#db
        .prepare(
          `INSERT INTO cursors(conversation, branch, through) VALUES(?,?,?)
           ON CONFLICT(conversation, branch) DO UPDATE SET through=max(through, excluded.through)`,
        )
        .run(conversation, branch, through);
    });
    return true;
  }

  /** Drops a conversation's messages and cursors. */
  forget(conversation: string) {
    this.#transaction(() => {
      this.#db
        .prepare("DELETE FROM messages WHERE conversation=?")
        .run(conversation);
      this.#db
        .prepare("DELETE FROM cursors WHERE conversation=?")
        .run(conversation);
    });
  }

  /**
   * Best matches of `match` (an `ftsQuery` expression, never raw input) among `conversations` by bm25, newest first on
   * ties: the scope applies before ranking and the limit. At most `limit`, with `more` when there were further matches. Snippets mark matches with `MARK_START`/`MARK_END`.
   */
  messages(
    match: string,
    conversations: readonly string[],
    limit = MESSAGE_LIMIT,
  ): { hits: MessageHit[]; more: boolean } {
    const rows = this.#db
      .prepare(
        `SELECT m.conversation, m.entryId, m.branch, m.role,
           substr(snippet(message_search, 0, '${MARK_START}', '${MARK_END}', '…', 16), 1, 400) AS snippet
         FROM message_search JOIN messages m ON m.rowid = message_search.rowid
         WHERE message_search MATCH ? AND m.conversation IN (SELECT value FROM json_each(?))
         ORDER BY bm25(message_search), m.timestamp DESC LIMIT ?`,
      )
      .all(match, JSON.stringify(conversations), limit + 1);
    return {
      hits: rows.slice(0, limit).map((row) => ({
        conversation: String(row.conversation) as ConversationId,
        entryId: Number(row.entryId),
        branch: Number(row.branch),
        role: row.role === "user" ? "user" : "assistant",
        snippet: String(row.snippet),
      })),
      more: rows.length > limit,
    };
  }

  close() {
    this.#db.close();
  }
}
