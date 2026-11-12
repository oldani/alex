// Adapted from pi/apps/p2/src/runtime/chord.ts (MIT).
import {
  ChordError,
  defineRegistry,
  keyedEntries,
  type Contract,
  type Reference,
  type Registry,
  type Watchable,
  type HostError,
  type FacetHost as ChordFacetHost,
} from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { AlexPrincipal, Self } from "./index.ts";
type FacetHost = ChordFacetHost<AlexPrincipal>;
type Variants<R> = R extends { readonly variant: infer V }
  ? Exclude<V, undefined>
  : never;
/** The variants of a reference to `C` (remote types), or `never`. */
export type VariantOf<C extends Contract> = Variants<Reference<C>>;

/**
 * `ref` narrowed to `variant`, for code that knows which variant its principal gets (a worker's `Sessions` is `worker`):
 * throws `invalid/member` when the live reference is in another one.
 */
export function expectVariant<
  R extends { readonly variant: unknown },
  const V extends Variants<R>,
>(ref: R, variant: V): Extract<R, { readonly variant: V }> {
  if (ref.variant !== variant)
    throw new ChordError({
      code: "invalid",
      reason: "member",
      message: `expected variant ${String(variant)}, got ${String(ref.variant)}`,
    });
  return ref as Extract<R, { readonly variant: V }>;
}

/**
 * `ref` if it is in one of `variants`, else `undefined` (a reference still loading has no variant yet). A runtime check
 * of `ref.variant`: code that depends on a variant narrows with it instead of casting.
 */
export function inVariant<
  R extends { readonly variant: unknown },
  const V extends Variants<R>,
>(
  ref: R | undefined,
  ...variants: readonly V[]
): Extract<R, { readonly variant: V }> | undefined {
  return ref !== undefined &&
    (variants as readonly unknown[]).includes(ref.variant)
    ? (ref as Extract<R, { readonly variant: V }>)
    : undefined;
}

const NEVER_ABORTED = new AbortController().signal;

/** `context`'s abort signal (a routine's, a handler's); one that never aborts for a context without one. */
export const signalOf = (context: Context): AbortSignal =>
  context.abortSignal ?? NEVER_ABORTED;

/** One line for a host's background error, as p2's logs and owner notices show it. */
export function hostErrorText(error: HostError): string {
  const message = (value: unknown) =>
    value instanceof Error ? value.message : String(value);
  switch (error.kind) {
    case "registry_undeclared":
      return `registry ${error.registry} has contributions (${error.plugins.join(", ")}) and no provider`;
    case "unbound_long":
      return `a request has waited for ${error.waitingFor} since ${new Date(error.since).toISOString()}: ${error.error.message}`;
    case "transaction_cancelled":
      return `${error.object}: a transaction was cancelled before it committed (${message(error.error)})`;
  }
  const failure =
    "error" in error
      ? error.error
      : "failure" in error
        ? error.failure.error
        : undefined;
  return `${error.kind}: ${message(failure)}`;
}

/** A plain listener source outside Chord (a watcher's events): `subscribe` returns its stop. */
export type Subscribable<T> = {
  subscribe(listener: (value: T) => void): () => void;
};

/**
 * Resolves with the first value of `source` that `done` accepts (the current one included); aborting `context`
 * rejects.
 */
export async function until<T>(
  source: Watchable<T>,
  done: (value: T) => boolean,
  context: Context,
): Promise<T> {
  const watch = await source.watch(context);
  try {
    if (done(watch.value)) return watch.value;
    return await new Promise<T>((resolve, reject) => {
      watch.start(async (call) => {
        if (call.kind === "value" && done(call.value)) resolve(call.value);
      });
      void watch.closed.then((end) =>
        reject(
          end.kind === "failed" ? end.error : new Error(`watch ${end.kind}`),
        ),
      );
    });
  } finally {
    await watch.stop();
  }
}

/** A registry of keyed contributions (`{ key: value }`), composed into one map: v1's registry tables. */
export type KeyedRegistry<V> = Registry<
  Readonly<Record<string, V>>,
  ReadonlyMap<string, V>
>;

/** Declares a keyed registry; its defining facet serves it with `serveKeyed` on every host kind that reads it. */
export const keyedRegistry = <V>(name: string): KeyedRegistry<V> =>
  defineRegistry<Readonly<Record<string, V>>, ReadonlyMap<string, V>>(name, {
    version: 1,
  });

/** Serves a keyed registry: every contribution's keys, a duplicate reported and the first plugin by name kept. */
export function serveKeyed<V>(
  host: FacetHost,
  registry: KeyedRegistry<V>,
): void {
  host.serve(registry, {
    compose: (table, { report }) =>
      new Map(
        [...keyedEntries(table, (value) => value, report)].map(
          ([key, item]) => [key, item.value],
        ),
      ),
  });
}

/**
 * A state source following a native that tells listeners of its changes (`subscribe` returns the stop): `self.follow`
 * of a synchronous observer, so the state is the native's, never a copy a routine keeps. Its value is `read()` at
 * activation and after every change, sent whole (`[["r", value]]`: derives over it diff for the wire). Both run once
 * the object's natives opened, so they may read a native's `.value`. A change the native makes inside a method
 * reaches the source before the method's answer (an off-batch change commits on the next microtask).
 */
export function followNative<T extends JsonValue>(
  self: Self,
  subscribe: (changed: () => void) => () => void,
  read: () => T,
): Watchable<T> {
  return self.follow(async (observer, context) => {
    const detach = subscribe(() => {
      const value = read();
      observer.advance(
        { kind: "value", value, ops: [["r", value]], retired: false },
        context,
      );
    });
    return { value: read(), detach };
  });
}
