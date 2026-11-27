import {
  Dialog as DialogRoot,
  DialogBackdrop,
  DialogClose,
  DialogContent as DialogContentPart,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { omit, useContext, type ComponentProps } from "solid-js";
import { createInstant, InstantContext } from "./popup";
import { floating, merged } from "./styles";

export { createDialogController } from "@ui-sdk/solid/dialog";
export { DialogClose, DialogDescription, DialogTitle, DialogTrigger };

export const dialogMotion = [
  "transition-[opacity,scale] duration-250 ease-out",
  "data-starting-style:opacity-0 data-ending-style:opacity-0",
  "motion-safe:data-starting-style:scale-96 motion-safe:data-ending-style:scale-96",
  "data-instant:transition-none",
].join(" ");

export const backdrop =
  "fixed inset-0 bg-overlay transition-opacity duration-250 ease-out data-starting-style:opacity-0 data-ending-style:opacity-0 data-instant:transition-none";

/** `instant`: the caller opened it from the keyboard (a shortcut), so it doesn't animate. */
export function Dialog(
  props: ComponentProps<typeof DialogRoot> & { instant?: boolean },
) {
  const motion = createInstant();
  const rest = omit(props, "onOpenChange", "instant");
  return (
    <InstantContext value={() => !!props.instant || motion.instant()}>
      <DialogRoot {...rest} onOpenChange={motion.track(props.onOpenChange)} />
    </InstantContext>
  );
}

export function DialogContent(props: ComponentProps<typeof DialogContentPart>) {
  const instant = useContext(InstantContext);
  const rest = omit(props, "class", "children");
  return (
    <>
      <DialogBackdrop
        data-instant={instant() ? "" : undefined}
        class={backdrop}
      />
      <DialogContentPart
        {...rest}
        data-instant={instant() ? "" : undefined}
        class={merged(
          `${floating} ${dialogMotion} overflow-hidden rounded-4xl outline-none`,
          props.class,
        )}
      >
        {props.children}
      </DialogContentPart>
    </>
  );
}
