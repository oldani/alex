import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
import { granted, type GrantedRef, type With } from "@alex/app/v1";
import { until } from "solid-js";
import type { ChordHost } from "@/lib/chord/connection";

export type Chord = { host: ChordHost; loaded: () => boolean };

export const context = (signal?: AbortSignal) =>
  signal ? withAbortSignal(signal, BACKGROUND_CONTEXT) : BACKGROUND_CONTEXT;

/** The held reference, once the host has loaded and holds it. */
export async function ready<T>(ref: () => T | undefined): Promise<T> {
  return ref() ?? (await until(ref));
}

/**
 * A held reference once it is live and its binding granted `members` (the page is always an owner, so an owner's);
 * `undefined` until then. It reads the reference's state, so what follows it runs again when the grant arrives.
 */
export const grantedOf =
  <R extends GrantedRef, const M extends keyof R>(
    held: { ref: () => R | undefined; state: () => unknown },
    ...members: readonly M[]
  ) =>
  (): With<R, M> | undefined => {
    held.state();
    return granted(held.ref(), ...members);
  };
