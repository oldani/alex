/** Modal surfaces owned by the layout. At most one is open at a time. */
export type Overlay = "none" | "project" | "folder" | "palette" | "settings";

/** Open/close props for one overlay, as taken by the modal components. */
export type OverlayBinding = {
  open: boolean;
  setOpen: (value: boolean) => void;
};
