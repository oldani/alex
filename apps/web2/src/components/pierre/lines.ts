import type { DiffLineAnnotation, SelectedLineRange } from "@pierre/diffs";

/**
 * Lines the owner can select and annotate, such as review comments: what to show under which lines, how to render
 * it, the selection to keep, and what a finished selection or a gutter press does.
 */
export type LineInteraction<M> = {
  annotations: DiffLineAnnotation<M>[];
  render: (annotation: DiffLineAnnotation<M>) => HTMLElement | undefined;
  selected: SelectedLineRange | null;
  onSelect: (range: SelectedLineRange | null) => void;
};

/** Pierre's options for `lines`: selection and the gutter's button, both ending in `onSelect`. */
export const interactionOptions = <M>(lines: LineInteraction<M>) => ({
  enableLineSelection: true,
  enableGutterUtility: true,
  onGutterUtilityClick: (range: SelectedLineRange) => lines.onSelect(range),
  onLineSelectionEnd: (range: SelectedLineRange | null) =>
    lines.onSelect(range),
});
