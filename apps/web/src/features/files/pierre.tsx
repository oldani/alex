import { useMemo, type ReactNode } from "react";
import { WorkerPoolContextProvider } from "@pierre/diffs/react";
import { useTheme } from "@/features/settings/use-theme";
const theme = { light: "pierre-light", dark: "pierre-dark" };
const poolOptions = {
  poolSize: 2,
  workerFactory: () =>
    new Worker(new URL("@pierre/diffs/worker/worker.js", import.meta.url), {
      type: "module",
    }),
};
const highlighterOptions = { theme };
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
export function useDiffOptions(split = false) {
  const { dark } = useTheme();
  return useMemo(
    () => ({
      theme,
      themeType: dark ? ("dark" as const) : ("light" as const),
      overflow: "wrap" as const,
      diffStyle: split ? ("split" as const) : ("unified" as const),
    }),
    [dark, split],
  );
}
