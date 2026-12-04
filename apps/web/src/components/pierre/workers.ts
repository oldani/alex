import { getOrCreateWorkerPoolSingleton } from "@pierre/diffs/worker";
import { codeTheme } from "./theme";

/** Pierre's highlighter workers, shared by every code view: Pierre keeps the pool itself. */
export const workerPool = () =>
  getOrCreateWorkerPoolSingleton({
    poolOptions: {
      poolSize: 2,
      workerFactory: () =>
        new Worker(new URL("@pierre/diffs/worker/worker.js", import.meta.url), {
          type: "module",
        }),
    },
    highlighterOptions: {
      theme: codeTheme,
      preferredHighlighter: "highlights",
    },
  });
