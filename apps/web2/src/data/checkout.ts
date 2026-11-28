import type {
  CommitDetail,
  CommitSummary,
  FileDiff,
  Repo,
  Side,
  Stage,
  WorkingChange,
} from "@plugins/files/contract";
import { ConversationFiles, ProjectFiles } from "@plugins/files/contract";
import { canonicalJson, contract, createLive } from "@/lib/chord/primitives";
import { context, ready, type Chord } from "./chord";

/**
 * Which folder: a project's own checkout (a preview, before a conversation starts), or a conversation's folder, which
 * may be its own or a shared worktree. Never stand one in for the other: writes go to the folder named here.
 */
export type CheckoutTarget =
  | { project: string; watch: boolean }
  | { conversation: string; watch: boolean };

export const targetKey = (target: CheckoutTarget) =>
  "project" in target
    ? `project:${target.project}`
    : `conversation:${target.conversation}`;

/** A folder's git state, files and writes. */
export type CheckoutFiles = {
  repo: () => Repo | undefined;
  /** Raised by every refresh: open views read their file or list again. */
  revision: () => number | undefined;
  changes: () => readonly WorkingChange[] | undefined;
  /** How many changes have a staged part, past the 1,000-row list. */
  staged: () => number | undefined;
  truncated: () => boolean | undefined;
  files(signal?: AbortSignal): Promise<{ paths: string[]; truncated: boolean }>;
  read(path: string, signal?: AbortSignal): Promise<Side>;
  diff(
    input: { path: string; commit?: string; stage?: Stage },
    signal?: AbortSignal,
  ): Promise<FileDiff>;
  log(
    input: { skip: number; limit: number },
    signal?: AbortSignal,
  ): Promise<{ commits: CommitSummary[]; more: boolean }>;
  commit(hash: string, signal?: AbortSignal): Promise<CommitDetail>;
  stage(paths: readonly string[]): Promise<unknown>;
  unstage(paths: readonly string[]): Promise<unknown>;
  discard(paths: readonly string[]): Promise<unknown>;
  createCommit(input: {
    message: string;
    all: boolean;
  }): Promise<{ hash: string }>;
  /** Only a project's checkout switches; a conversation stays on its branch. */
  switchBranch(name: string): Promise<unknown>;
  refresh(): Promise<unknown>;
};

export type CheckoutData = {
  /** A folder's files while `target()` is defined, held and read by that target. Call it in a component. */
  useFiles(target: () => CheckoutTarget | undefined): CheckoutFiles;
};

/** A call that started on one target and would land on another once its reference is ready. */
export const targetChanged = () =>
  new Error("The checkout changed. Try again.");

export function chordCheckout(chord: Chord): CheckoutData {
  return {
    useFiles(target) {
      const project = contract(chord, ProjectFiles, () => {
        const value = target();
        return value && "project" in value ? value : undefined;
      });
      const conversation = contract(chord, ConversationFiles, () => {
        const value = target();
        return value && "conversation" in value ? value : undefined;
      });
      const held = () => project.ref() ?? conversation.ref();
      const key = () => {
        const value = target();
        return value ? canonicalJson(value) : undefined;
      };
      /** The reference for the target this call started on; a switch meanwhile refuses the call. */
      const ref = async () => {
        const started = key();
        const value = await ready(held);
        if (key() !== started) throw targetChanged();
        return value;
      };
      return {
        repo: createLive(() => held()?.repo),
        revision: createLive(() => held()?.revision),
        changes: createLive(() => held()?.changes),
        staged: createLive(() => held()?.staged),
        truncated: createLive(() => held()?.truncated),
        files: async (signal) => (await ref()).files({}, context(signal)),
        read: async (path, signal) =>
          (await ref()).read({ path }, context(signal)),
        diff: async (input, signal) =>
          (await ref()).diff(input, context(signal)),
        log: async (input, signal) => (await ref()).log(input, context(signal)),
        commit: async (hash, signal) =>
          (await ref()).commit({ hash }, context(signal)),
        stage: async (paths) =>
          (await ref()).stage({ paths: [...paths] }, context()),
        unstage: async (paths) =>
          (await ref()).unstage({ paths: [...paths] }, context()),
        discard: async (paths) =>
          (await ref()).discard({ paths: [...paths] }, context()),
        createCommit: async (input) =>
          (await ref()).createCommit(input, context()),
        switchBranch: async (name) => {
          const value0 = target();
          if (value0 && !("project" in value0))
            throw new Error("A conversation's folder stays on its branch.");
          const started = key();
          const value = await ready(project.ref);
          if (key() !== started) throw targetChanged();
          return value.switchBranch({ name }, context());
        },
        refresh: async () => (await ref()).refresh({}, context()),
      };
    },
  };
}
