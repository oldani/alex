import { FileDiff, type FileDiffMetadata } from "@pierre/diffs";
import { createEffect, onSettled } from "solid-js";
import { codeCSS, codeTheme, codeThemeType } from "./theme";
import { workerPool } from "./workers";

/** A unified diff in Pierre's theme: scrolls sideways, never wraps. */
export function CodeDiff(props: { fileDiff: FileDiffMetadata; label: string }) {
  let host: HTMLDivElement | undefined;
  let view: FileDiff | undefined;
  onSettled(() => {
    if (!host) return;
    const instance = new FileDiff(
      {
        theme: codeTheme,
        themeType: codeThemeType,
        diffStyle: "unified",
        overflow: "scroll",
        disableFileHeader: true,
        diffIndicators: "classic",
        hunkSeparators: "line-info",
        unsafeCSS: codeCSS,
      },
      workerPool(),
    );
    view = instance;
    instance.render({ fileDiff: props.fileDiff, containerWrapper: host });
    return () => {
      instance.cleanUp();
      view = undefined;
    };
  });
  createEffect(
    () => props.fileDiff,
    (fileDiff) => {
      if (host) view?.render({ fileDiff, containerWrapper: host });
    },
    { defer: true },
  );
  return (
    <div
      ref={(element) => (host = element)}
      role="region"
      aria-label={props.label}
      class="min-w-0 bg-code"
    />
  );
}
