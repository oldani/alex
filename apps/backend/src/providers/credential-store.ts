import type { SqliteDatabase } from "@earendil-works/chord/sqlite";
import type {
  AuthOperationOptions,
  Credential,
  CredentialInfo,
  CredentialStore,
} from "@earendil-works/pi-ai";
import {
  operationSignal,
  raceWithAbortSignal,
} from "@earendil-works/pi-ai/utils/abort";
import {
  compile,
  lit,
  map,
  num,
  obj,
  opt,
  str,
  union,
} from "@earendil-works/pi-schema";

const credential = compile(
  union([
    obj({
      type: lit("api_key"),
      key: str({ minLength: 1 }),
      env: opt(map(str())),
    }),
    obj(
      {
        type: lit("oauth"),
        access: str({ minLength: 1 }),
        refresh: str({ minLength: 1 }),
        expires: num(),
      },
      { open: true },
    ),
  ]),
);

export type CredentialEvents = {
  /** A credential was written or removed. */
  onChange?: (providerId: string) => void;
  /** A stored OAuth credential failed to refresh. */
  onRefreshFailed?: (providerId: string) => void;
  /** A stored row is unreadable; it reads as absent. Never log its contents. */
  onCorrupt?: (providerId: string) => void;
};

/** Writes are serialized per provider, mirroring pi-ai's `InMemoryCredentialStore`. */
export class SqliteCredentialStore implements CredentialStore {
  private chains = new Map<string, Promise<unknown>>();
  constructor(
    private db: SqliteDatabase,
    private events: CredentialEvents = {},
  ) {}
  private enqueue<T>(
    id: string,
    task: () => Promise<T>,
    options?: AuthOperationOptions,
  ): Promise<T> {
    const signal = operationSignal(options?.signal);
    const previous = this.chains.get(id) ?? Promise.resolve();
    const queued = (async () => {
      await previous.catch(() => {});
      signal.throwIfAborted();
      return task();
    })();
    const tail = queued.catch(() => {});
    this.chains.set(id, tail);
    void tail.then(() => {
      if (this.chains.get(id) === tail) this.chains.delete(id);
    });
    return raceWithAbortSignal(queued, signal);
  }
  async read(
    id: string,
    options?: AuthOperationOptions,
  ): Promise<Credential | undefined> {
    options?.signal?.throwIfAborted();
    const row = await this.db.get<{ value: string }>(
      "SELECT value FROM credentials WHERE provider_id = ?",
      id,
    );
    if (!row) return undefined;
    try {
      const value: unknown = JSON.parse(row.value);
      if (credential.check(value)) return value;
    } catch {
      // Reported below as corrupt.
    }
    this.events.onCorrupt?.(id);
    return undefined;
  }
  async list(
    options?: AuthOperationOptions,
  ): Promise<readonly CredentialInfo[]> {
    options?.signal?.throwIfAborted();
    return this.db.all<{ providerId: string; type: Credential["type"] }>(
      "SELECT provider_id AS providerId, type FROM credentials",
    );
  }
  modify(
    id: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
    options?: AuthOperationOptions,
  ) {
    return this.enqueue(
      id,
      async () => {
        const current = await this.read(id, options);
        let next: Credential | undefined;
        try {
          next = await fn(current);
        } catch (error) {
          // pi-ai refreshes OAuth inside modify(); a throw here is a failed refresh.
          if (!options?.signal?.aborted && current?.type === "oauth")
            this.events.onRefreshFailed?.(id);
          throw error;
        }
        options?.signal?.throwIfAborted();
        if (next !== undefined) {
          await this.db.run(
            "INSERT INTO credentials (provider_id, type, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(provider_id) DO UPDATE SET type=excluded.type, value=excluded.value, updated_at=excluded.updated_at",
            id,
            next.type,
            JSON.stringify(next),
            Date.now(),
          );
          this.events.onChange?.(id);
        }
        return next ?? current;
      },
      options,
    );
  }
  delete(id: string, options?: AuthOperationOptions) {
    return this.enqueue(
      id,
      async () => {
        const row = await this.db.get(
          "SELECT 1 FROM credentials WHERE provider_id = ?",
          id,
        );
        if (!row) return;
        await this.db.run("DELETE FROM credentials WHERE provider_id = ?", id);
        this.events.onChange?.(id);
      },
      options,
    );
  }
}
