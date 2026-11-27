import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
import { until } from "solid-js";
import type { ChordHost } from "@/lib/chord/connection";

export type Chord = { host: ChordHost; loaded: () => boolean };

export const context = (signal?: AbortSignal) =>
  signal ? withAbortSignal(signal, BACKGROUND_CONTEXT) : BACKGROUND_CONTEXT;

/** The held reference, once the host has loaded and holds it. */
export async function ready<T>(ref: () => T | undefined): Promise<T> {
  return ref() ?? (await until(ref));
}

/** A held reference's owner variant: the page is always an owner, so the members are the owner's. */
export const owner = <R>(ref: R) =>
  ref as Extract<R, { readonly variant: "owner" | undefined }>;
