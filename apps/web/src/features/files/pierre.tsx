import { useMemo, type ReactNode } from "react";
import type { BaseDiffOptions } from "@pierre/diffs";
import type { WorkerInitializationRenderOptions } from "@pierre/diffs/worker";
import { WorkerPoolContextProvider } from "@pierre/diffs/react";
import { useIsDark } from "@/features/settings/use-theme";
const theme = { light: "pierre-light", dark: "pierre-dark" };
const poolOptions = {
  poolSize: 2,
  workerFactory: () =>
    new Worker(new URL("@pierre/diffs/worker/worker.js", import.meta.url), {
      type: "module",
    }),
};
const highlighterOptions = {
  theme,
  preferredHighlighter: "highlights",
} satisfies WorkerInitializationRenderOptions;
export function PierreProvider({ children }: { children: ReactNode }) {
  return (
    <WorkerPoolContextProvider
      poolOptions={poolOptions}
      highlighterOptions={highlighterOptions}
    >
      {children}
    </WorkerPoolContextProvider>
  );
}
export function useDiffOptions() {
  const dark = useIsDark();
  return useMemo(
    () =>
      ({
        theme,
        preferredHighlighter: highlighterOptions.preferredHighlighter,
        themeType: dark ? ("dark" as const) : ("light" as const),
        overflow: "wrap" as const,
        diffStyle: "unified" as const,
      }) satisfies BaseDiffOptions,
    [dark],
  );
}
