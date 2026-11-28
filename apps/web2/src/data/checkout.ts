import type {
  CommitDetail,
  CommitSummary,
  FileDiff,
  Repo,
  Side,
  Stage,
  WorkingChange,
} from "@plugins/files/contract";
import { ProjectFiles } from "@plugins/files/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, ready, type Chord } from "./chord";

export type CheckoutParams = { project: string; watch: boolean };

/** A project's checkout: its git state, files and writes. */
export type ProjectFilesData = {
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
  switchBranch(name: string): Promise<unknown>;
  refresh(): Promise<unknown>;
};

export type CheckoutData = {
  /** A project's checkout while `params()` is defined. Call it in a component. */
  useFiles(params: () => CheckoutParams | undefined): ProjectFilesData;
};

export function chordCheckout(chord: Chord): CheckoutData {
  return {
    useFiles(params) {
      const held = contract(chord, ProjectFiles, params);
      const ref = () => ready(held.ref);
      return {
        repo: createLive(() => held.ref()?.repo),
        revision: createLive(() => held.ref()?.revision),
        changes: createLive(() => held.ref()?.changes),
        staged: createLive(() => held.ref()?.staged),
        truncated: createLive(() => held.ref()?.truncated),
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
        switchBranch: async (name) =>
          (await ref()).switchBranch({ name }, context()),
        refresh: async () => (await ref()).refresh({}, context()),
      };
    },
  };
}
