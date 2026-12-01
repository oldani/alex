import type { Stage } from "@plugins/files/contract";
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

export type CheckoutData = ReturnType<typeof chordCheckout>;
/** A folder's git state, files and writes. */
export type CheckoutFiles = ReturnType<CheckoutData["useFiles"]>;

/** A call that started on one target and would land on another once its reference is ready. */
export const targetChanged = () =>
  new Error("The checkout changed. Try again.");

export function chordCheckout(chord: Chord) {
  return {
    /** A folder's files while `target()` is defined, held and read by that target. Call it in a component. */
    useFiles(target: () => CheckoutTarget | undefined) {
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
        /** Raised by every refresh: open views read their file or list again. */
        revision: createLive(() => held()?.revision),
        changes: createLive(() => held()?.changes),
        /** How many changes have a staged part, past the 1,000-row list. */
        staged: createLive(() => held()?.staged),
        truncated: createLive(() => held()?.truncated),
        files: async (signal?: AbortSignal) =>
          (await ref()).files({}, context(signal)),
        read: async (path: string, signal?: AbortSignal) =>
          (await ref()).read({ path }, context(signal)),
        diff: async (
          input: { path: string; commit?: string; stage?: Stage },
          signal?: AbortSignal,
        ) => (await ref()).diff(input, context(signal)),
        log: async (
          input: { skip: number; limit: number },
          signal?: AbortSignal,
        ) => (await ref()).log(input, context(signal)),
        commit: async (hash: string, signal?: AbortSignal) =>
          (await ref()).commit({ hash }, context(signal)),
        stage: async (paths: readonly string[]) =>
          (await ref()).stage({ paths: [...paths] }, context()),
        unstage: async (paths: readonly string[]) =>
          (await ref()).unstage({ paths: [...paths] }, context()),
        discard: async (paths: readonly string[]) =>
          (await ref()).discard({ paths: [...paths] }, context()),
        createCommit: async (input: { message: string; all: boolean }) =>
          (await ref()).createCommit(input, context()),
        /** Only a project's checkout switches; a conversation stays on its branch. */
        switchBranch: async (name: string) => {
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
