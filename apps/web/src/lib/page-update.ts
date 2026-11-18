/**
 * Reloads the page onto a new web build once it can lose nothing. The server names the build pages should run
 * (`Developer.webBuild`); a page running another one reloads as soon as every message is accepted, no conversation
 * is being created, and every composer text is empty or saved. Under Vite's dev server the page has no build ID and
 * never reloads.
 */
import { useEffect, useState } from "react";
import { useWatch } from "@earendil-works/chord/react";
import { Developer } from "@plugins/developer/contract";
import { useContract } from "@/lib/chord";
import { conversationStarts } from "@/features/composer/conversation-start";
import { allOutboxesSent, subscribeOutboxes } from "@/features/composer/outbox";
import { subscribeComposerTexts } from "@/features/composer/composer-text";
import {
  draftsSaved,
  subscribeDrafts,
} from "@/features/composer/use-server-draft";

const CHECK_EVERY_MS = 5000;

/** Whether reloading now loses nothing the owner typed or sent. */
export const pageSettled = () =>
  allOutboxesSent() && !conversationStarts.pending() && draftsSaved();

/** Calls `listener` when anything `pageSettled` reads changes. */
export function subscribePageSettled(listener: () => void): () => void {
  const stops = [
    subscribeOutboxes(listener),
    conversationStarts.subscribe(listener),
    subscribeComposerTexts(listener),
    subscribeDrafts(listener),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

export class PageUpdate {
  readonly #running: string | null;
  readonly #reload: () => void;
  readonly #settled: () => boolean;
  readonly #subscribe: (listener: () => void) => () => void;
  #stop: (() => void) | undefined;
  #reloaded = false;

  constructor(options: {
    /** This page's build, `null` under the dev server. */
    running: string | null;
    reload: () => void;
    settled: () => boolean;
    subscribe: (listener: () => void) => () => void;
  }) {
    this.#running = options.running;
    this.#reload = options.reload;
    this.#settled = options.settled;
    this.#subscribe = options.subscribe;
  }

  /** The build the server names now; `undefined` while it isn't known. */
  offer(build: string | null | undefined): void {
    const waiting =
      this.#running !== null &&
      typeof build === "string" &&
      build !== this.#running;
    if (!waiting) {
      this.dispose();
      return;
    }
    if (this.#check() || this.#stop) return;
    const check = () => void this.#check();
    const hidden = () => {
      if (document.visibilityState === "hidden") check();
    };
    const unsubscribe = this.#subscribe(check);
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", hidden);
    this.#stop = () => {
      unsubscribe();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", hidden);
    };
  }

  dispose(): void {
    this.#stop?.();
    this.#stop = undefined;
  }

  /** Reloads if the page can lose nothing; whether it did. */
  #check(): boolean {
    if (this.#reloaded || !this.#settled()) return this.#reloaded;
    this.#reloaded = true;
    this.dispose();
    this.#reload();
    return true;
  }
}

/** Keeps this page on the server's web build. */
export function usePageUpdate() {
  const { ref } = useContract(Developer, {});
  const build = useWatch(ref?.variant === "owner" ? ref.webBuild : undefined);
  const [update] = useState(
    () =>
      new PageUpdate({
        running: __ALEX_BUILD__,
        reload: () => location.reload(),
        settled: pageSettled,
        subscribe: subscribePageSettled,
      }),
  );
  useEffect(() => update.offer(build), [update, build]);
  useEffect(() => () => update.dispose(), [update]);
}
