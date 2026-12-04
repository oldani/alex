// Adapted from pi/apps/p2/src/runtime/chord.ts (MIT).
import {
  allow,
  constant,
  defineRegistry,
  forbidden,
  keyedEntries,
  type Admit,
  type Contract,
  type ParamsOf,
  type RefState,
  type Registry,
  type TickName,
  type Watchable,
  type HostError,
  type FacetHost as ChordFacetHost,
} from "@earendil-works/chord";
import type { NativeWatchable } from "@earendil-works/chord/watch";
import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { AlexPrincipal, Self } from "./index.ts";
type FacetHost = ChordFacetHost<AlexPrincipal>;
/** What every held reference has: its state (loading, live, failed, ended). */
type LiveRef = { readonly state: NativeWatchable<RefState> };
/** A reference to a remote object: also the names its binding granted (ticks and the members they give). */
export type GrantedRef = LiveRef & { readonly granted: ReadonlySet<string> };

/**
 * `admit` for a contract whose audiences its principal alone decides (owners and workers): grants what `grants`
 * names for the principal and params, for the object's whole life.
 */
export function grantBy<C extends Contract>(
  grants: (
    principal: AlexPrincipal,
    params: ParamsOf<C>,
  ) => readonly TickName<C>[],
): Admit<C, AlexPrincipal> {
  // `AllowedOf<C>` is `{ granted?: TickName<C>[] }`, which TypeScript cannot resolve for a generic `C`.
  return ((params: ParamsOf<C>, principal: AlexPrincipal) =>
    constant(
      allow({ granted: [...grants(principal, params)] as string[] }),
    )) as never;
}

/**
 * The implementation of a member a tick gives, for a principal whose admission never grants it: never called (Chord
 * exposes such a member only when granted).
 */
export const notGranted = (): never => {
  throw forbidden("not granted");
};

/** `notGranted` for each of `members`: what a factory returns for the ticked members its principal never gets. */
export function ungranted<const M extends string>(
  members: readonly M[],
): { readonly [K in M]: () => never } {
  return Object.fromEntries(members.map((member) => [member, notGranted])) as {
    readonly [K in M]: () => never;
  };
}

/** `R` with its given members `M` there. */
export type With<R, M extends keyof R> = R & {
  readonly [K in M]-?: NonNullable<R[K]>;
};

/** `ref` if it is live, else `undefined` (loading, failed, ended). */
export function live<R extends LiveRef>(ref: R | undefined): R | undefined {
  return ref !== undefined && ref.state.value.kind === "live" ? ref : undefined;
}

/**
 * `ref` if it is live and its binding granted every one of `members`, else `undefined`: a reference still loading
 * returns `undefined`, never throws.
 */
export function granted<R extends GrantedRef, const M extends keyof R>(
  ref: R | undefined,
  ...members: readonly M[]
): With<R, M> | undefined {
  // The members are there exactly while granted: TypeScript cannot see the check.
  const held = live(ref);
  return held !== undefined &&
    members.every((member) => held.granted.has(member as string))
    ? (held as With<R, M>)
    : undefined;
}

/**
 * `ref` with `members`, for code that knows its principal is granted them (a worker's `Conversations` has `report`):
 * throws `forbidden` when its binding did not grant one.
 */
export function expectGranted<R extends GrantedRef, const M extends keyof R>(
  ref: R,
  ...members: readonly M[]
): With<R, M> {
  const missing = members.find((member) => !ref.granted.has(member as string));
  if (missing !== undefined) throw forbidden(`not granted ${String(missing)}`);
  return ref as With<R, M>;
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

/**
 * Resolves with the first value of `source` that `done` accepts (the current one included); aborting `context`
 * rejects.
 */
export async function until<T>(
  source: Watchable<T> | NativeWatchable<T>,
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

/** Reads `key` of a keyed registry at each use, as `harnessOf` reads its native; throws `missing` while it is absent. */
export function keyedOf<V>(
  self: Self,
  registry: KeyedRegistry<V>,
  key: string,
  missing: string,
) {
  const composed = self.registry(registry);
  return (): V => {
    const value = composed.value.get(key);
    if (!value) throw new Error(missing);
    return value;
  };
}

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
