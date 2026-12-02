import {
  File,
  type DiffLineAnnotation,
  type LineAnnotation,
} from "@pierre/diffs";
import { interactionOptions, type LineInteraction } from "./lines";
import { createEffect, onSettled } from "solid-js";
import { codeCSS, codeTheme, codeThemeType } from "./theme";
import { workerPool } from "./workers";

/** One file in Pierre's theme, with one gutter. `lines` lets the owner select and annotate lines (`additions` side). */
export function CodeFile<M = undefined>(props: {
  name: string;
  contents: string;
  label: string;
  overflow?: "scroll" | "wrap";
  lines?: LineInteraction<M> | undefined;
}) {
  let host: HTMLDivElement | undefined;
  let view: File<M> | undefined;
  // The latest `lines`, for Pierre's callbacks, which run outside any tracking scope.
  let current: LineInteraction<M> | undefined;
  const fileAnnotations = (lines: LineInteraction<M>): LineAnnotation<M>[] =>
    // A file has one side: Pierre's file annotations are the diff's without it (its metadata type is conditional).
    lines.annotations.map(
      ({ side: _side, ...annotation }) =>
        annotation as unknown as LineAnnotation<M>,
    );
  onSettled(() => {
    if (!host) return;
    const instance = new File(
      {
        theme: codeTheme,
        themeType: codeThemeType,
        overflow: props.overflow ?? "scroll",
        disableFileHeader: true,
        unsafeCSS: codeCSS,
        ...(props.lines
          ? {
              ...interactionOptions(props.lines),
              renderAnnotation: (annotation: LineAnnotation<M>) =>
                current?.render({
                  ...annotation,
                  side: "additions",
                } as DiffLineAnnotation<M>),
            }
          : {}),
      },
      workerPool(),
    );
    view = instance;
    instance.render({
      file: { name: props.name, contents: props.contents },
      containerWrapper: host,
      ...(props.lines ? { lineAnnotations: fileAnnotations(props.lines) } : {}),
    });
    return () => {
      instance.cleanUp();
      view = undefined;
    };
  });
  createEffect(
    () => ({ name: props.name, contents: props.contents }),
    (file) => {
      if (host) view?.render({ file, containerWrapper: host });
    },
    { defer: true },
  );
  createEffect(
    () => props.lines,
    (lines) => {
      current = lines;
      if (!lines || !view) return;
      // Pierre queues new annotations; rerender() applies them, after this effect.
      view.setLineAnnotations(fileAnnotations(lines));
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
