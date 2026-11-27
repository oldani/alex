import { File } from "@pierre/diffs";
import { createEffect, onSettled } from "solid-js";
import { codeCSS, codeTheme, codeThemeType } from "./theme";
import { workerPool } from "./workers";

/** One file in Pierre's theme, with one gutter. */
export function CodeFile(props: {
  name: string;
  contents: string;
  label: string;
}) {
  let host: HTMLDivElement | undefined;
  let view: File | undefined;
  onSettled(() => {
    if (!host) return;
    const instance = new File(
      {
        theme: codeTheme,
        themeType: codeThemeType,
        overflow: "scroll",
        disableFileHeader: true,
        unsafeCSS: codeCSS,
      },
      workerPool(),
    );
    view = instance;
    instance.render({
      file: { name: props.name, contents: props.contents },
      containerWrapper: host,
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
  return (
    <div
      ref={(element) => (host = element)}
      role="region"
      aria-label={props.label}
      class="min-w-0 bg-code"
    />
  );
}
