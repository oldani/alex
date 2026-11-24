// Adapted from pi/apps/p2/plugins/models/credentials.ts (MIT).
import type {
  AuthOperationOptions,
  Credential,
  CredentialInfo,
  CredentialStore,
} from "@earendil-works/pi-ai";
import { resolve } from "node:path";
import {
  compile,
  union,
  obj,
  str,
  opt,
  map,
  lit,
  num,
} from "@earendil-works/pi-schema";
import { LockedFile } from "./locked-file.ts";
import { raceWithAbortSignal } from "@earendil-works/pi-ai/utils/abort";
type Credentials = Record<string, Credential>;
const check = compile(
  map(
    union([
      obj({ type: lit("api_key"), key: opt(str()), env: opt(map(str())) }),
      obj(
        { type: lit("oauth"), access: str(), refresh: str(), expires: num() },
        { open: true },
      ),
    ]),
  ),
);
function parseCredentials(content: string | undefined): Credentials {
  const value: unknown = JSON.parse((content ?? "{}").replace(/^\uFEFF/, ""));
  if (!check.check(value)) throw new Error("Invalid auth.json credentials");
  return value;
}
export class FileCredentials implements CredentialStore {
  private readonly file: LockedFile;
  private lastGood: Credentials | undefined;
  constructor(
    path: string,
    private readonly onRefreshFailed: (
      providerId: string,
      credential: Extract<Credential, { type: "oauth" }>,
    ) => void = () => {},
  ) {
    this.file = new LockedFile(resolve(path));
  }

  close(): Promise<void> {
    return this.file.close();
  }

  async reload(options?: AuthOperationOptions): Promise<void> {
    options?.signal?.throwIfAborted();
    this.lastGood = parseCredentials(this.file.read());
  }

  private async latest(options?: AuthOperationOptions): Promise<Credentials> {
    try {
      await this.reload(options);
    } catch (error) {
      options?.signal?.throwIfAborted();
      if (this.lastGood === undefined) throw error; // Fail closed on invalid startup auth.
    }
    options?.signal?.throwIfAborted();
    return this.lastGood ?? {};
  }

  private metadata(): CredentialInfo[] {
    return Object.entries(this.lastGood ?? {}).map(
      ([providerId, credential]) => ({
        providerId,
        type: credential.type,
      }),
    );
  }

  async read(
    providerId: string,
    options?: AuthOperationOptions,
  ): Promise<Credential | undefined> {
    const data = await this.latest(options);
    const stored = Object.hasOwn(data, providerId)
      ? data[providerId]
      : undefined;
    if (!stored) return undefined;
    const credential = structuredClone(stored);
    return credential; // Literal API keys only: never execute auth.json content.
  }

  async list(
    options?: AuthOperationOptions,
  ): Promise<readonly CredentialInfo[]> {
    await this.latest(options);
    return this.metadata(); // Never executes key commands or exposes key/env/token values.
  }

  modify(
    providerId: string,
    update: (
      current: Credential | undefined,
    ) => Promise<Credential | undefined>,
    options?: AuthOperationOptions,
  ): Promise<Credential | undefined> {
    const operation = this.file
      .withLockAsync(async (content) => {
        const data = parseCredentials(content);
        const current = Object.hasOwn(data, providerId)
          ? data[providerId]
          : undefined;
        let candidate: Credential | undefined;
        try {
          candidate = await update(structuredClone(current));
        } catch (error) {
          if (current?.type === "oauth" && !options?.signal?.aborted)
            this.onRefreshFailed(providerId, structuredClone(current));
          throw error;
        }
        const next =
          candidate === undefined
            ? data
            : parseCredentials(
                JSON.stringify({ ...data, [providerId]: candidate }),
              );
        return {
          result: {
            data: next,
            credential: Object.hasOwn(next, providerId)
              ? next[providerId]
              : undefined,
          },
          ...(candidate === undefined
            ? {}
            : { next: JSON.stringify(next, null, 2) }),
        };
      }, options)
      .then((result) => {
        this.lastGood = result.data;
        return structuredClone(result.credential);
      });
    // Caller cancellation stops waiting, not ownership: the underlying file
    // callback retains its lock until it settles, and cannot write after abort.
    return options?.signal
      ? raceWithAbortSignal(operation, options.signal)
      : operation;
  }

  async delete(
    providerId: string,
    options?: AuthOperationOptions,
  ): Promise<void> {
    const data = await this.file.withLockAsync(async (content) => {
      const next = parseCredentials(content);
      delete next[providerId];
      return { result: next, next: JSON.stringify(next, null, 2) };
    }, options);
    this.lastGood = data;
  }
}
