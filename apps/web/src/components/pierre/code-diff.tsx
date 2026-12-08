import {
  FileDiff,
  type DiffLineAnnotation,
  type FileDiffMetadata,
} from "@pierre/diffs";
import { interactionOptions, type LineInteraction } from "./lines";
import { createEffect, onSettled } from "solid-js";
import { codeCSS, codeTheme, codeThemeType } from "./theme";
import { workerPool } from "./workers";

/** A unified diff in Pierre's theme. `lines` lets the owner select and annotate lines. */
export function CodeDiff<M = undefined>(props: {
  fileDiff: FileDiffMetadata;
  label: string;
  overflow?: "scroll" | "wrap";
  lines?: LineInteraction<M> | undefined;
}) {
  let host: HTMLDivElement | undefined;
  let view: FileDiff<M> | undefined;
  // The latest `lines`, for Pierre's callbacks, which run outside any tracking scope.
  let current: LineInteraction<M> | undefined;
  onSettled(() => {
    if (!host) return;
    const instance = new FileDiff(
      {
        theme: codeTheme,
        themeType: codeThemeType,
        diffStyle: "unified",
        overflow: props.overflow ?? "scroll",
        disableFileHeader: true,
        diffIndicators: "classic",
        hunkSeparators: "line-info",
        unsafeCSS: codeCSS,
        ...(props.lines
          ? {
              ...interactionOptions(props.lines),
              renderAnnotation: (annotation: DiffLineAnnotation<M>) =>
                current?.render(annotation),
            }
          : {}),
      },
      workerPool(),
    );
    view = instance;
    instance.render({
      fileDiff: props.fileDiff,
      containerWrapper: host,
      ...(props.lines ? { lineAnnotations: props.lines.annotations } : {}),
    });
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
  createEffect(
    () => props.lines,
    (lines) => {
      current = lines;
      if (!lines || !view) return;
      // Pierre queues new annotations; rerender() applies them, after this effect.
      view.setLineAnnotations(lines.annotations);
      const target = view;
      queueMicrotask(() => target.rerender());
    },
  );
  createEffect(
    () => props.lines?.selected,
    (selected) => view?.setSelectedLines(selected ?? null),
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
