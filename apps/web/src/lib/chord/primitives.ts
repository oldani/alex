import type { Contract, Reference, Watchable } from "@alex/app/v1";
import type { HoldOptions, ParamsOf, RefState } from "@earendil-works/chord";
import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
import type { NativeWatchable } from "@earendil-works/chord/watch";
import { createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { reloadForMismatch, type ChordHost } from "./connection";

/** JSON with sorted keys: two params objects that say the same thing hold the same reference. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
}

type Source<T> = Watchable<T> | NativeWatchable<T>;

/**
 * An accessor over `source`'s value, following each change until `source` changes or the owner is disposed. A value
 * belongs to the source that published it: after a switch the accessor reads `undefined` until the new source has a
 * value, and a late callback from the old source changes nothing.
 */
export function createLive<T>(
  source: () => Source<T> | undefined,
): () => T | undefined {
  const [value, setValue] = createSignal<{ from: Source<T>; v: T } | undefined>(
    undefined,
    { ownedWrite: true },
  );
  const current = createMemo(source);
  createEffect(current, (watchable) => {
    setValue(undefined);
    if (!watchable) return;
    const abort = new AbortController();
    const publish = (v: T) => {
      if (!abort.signal.aborted) setValue({ from: watchable, v });
    };
    const read = () => {
      try {
        publish(watchable.value);
      } catch {
        // A member not granted, or a reference not bound yet: no value.
      }
    };
    read();
    watchable.watch(withAbortSignal(abort.signal, BACKGROUND_CONTEXT)).then(
      (watch) => {
        if (abort.signal.aborted) return;
        watch.start(async (call) => {
          if (call.kind === "value") publish(call.value as T);
        });
        read();
      },
      () => {},
    );
    return () => abort.abort();
  });
  return () => {
    const published = value();
    return published && published.from === current() ? published.v : undefined;
  };
}

/**
 * Holds `Type` while `params()` is defined, releasing it when the params change (by value) or the owner is disposed.
 * `undefined` params hold nothing, so a draft never starts a worker. `options.follow` names the lists the page reads:
 * the first answer then carries them, a round trip sooner than following them once bound.
 */
export function contract<C extends Contract>(
  chord: { host: ChordHost; loaded: () => boolean },
  Type: C,
  params: () => ParamsOf<C> | undefined,
  options?: HoldOptions<C>,
) {
  const key = createMemo(() => {
    const value = params();
    return chord.loaded() && value !== undefined
      ? canonicalJson(value)
      : undefined;
  });
  const ref = createMemo((): Reference<C> | undefined => {
    const k = key();
    if (k === undefined) return undefined;
    const held = chord.host.hold(
      Type,
      JSON.parse(k),
      BACKGROUND_CONTEXT,
      options,
    );
    onCleanup(() => held.release());
    return held;
  });
  const state = createLive<RefState>(() => ref()?.state);
  createEffect(state, (value) => {
    if (
      value?.kind === "failed" &&
      value.cause.error.code === "contract_mismatch"
    )
      reloadForMismatch();
  });
  return {
    ref,
    state,
    error: () => {
      const value = state();
      return value?.kind === "failed"
        ? value.cause.error.message
        : value?.kind === "ended"
          ? value.error.message
          : "";
    },
  };
}

/** A one-off reference for `fn`, released after it (a method of a type the page doesn't hold). */
export async function call<C extends Contract, T>(
  host: ChordHost,
  Type: C,
  params: ParamsOf<C>,
  fn: (ref: Reference<C>) => Promise<T>,
): Promise<T> {
  const ref = await host.get(Type, params, BACKGROUND_CONTEXT);
  try {
    return await fn(ref);
  } finally {
    ref.release();
  }
}
