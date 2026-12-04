import {
  AlertDialog as AlertDialogRoot,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent as AlertDialogContentPart,
  AlertDialogDescription,
  AlertDialogTitle as AlertDialogTitlePart,
  AlertDialogTrigger,
} from "@ui-sdk/solid/alert-dialog";
import { omit, useContext, type ComponentProps } from "solid-js";
import { backdrop, dialogMotion } from "./dialog";
import { createInstant, InstantContext } from "./popup";
import { floating, merged } from "./styles";

export { AlertDialogClose, AlertDialogDescription, AlertDialogTrigger };

export function AlertDialog(props: ComponentProps<typeof AlertDialogRoot>) {
  const motion = createInstant();
  const rest = omit(props, "onOpenChange");
  return (
    <InstantContext value={motion.instant}>
      <AlertDialogRoot
        {...rest}
        onOpenChange={motion.track(props.onOpenChange)}
      />
    </InstantContext>
  );
}

export function AlertDialogContent(
  props: ComponentProps<typeof AlertDialogContentPart>,
) {
  const instant = useContext(InstantContext);
  const rest = omit(props, "class", "children");
  return (
    <>
      <AlertDialogBackdrop
        data-instant={instant() ? "" : undefined}
        class={backdrop}
      />
      <AlertDialogContentPart
        {...rest}
        data-instant={instant() ? "" : undefined}
        class={merged(
          `${floating} ${dialogMotion} w-full max-w-md rounded-4xl p-6 outline-none`,
          props.class,
        )}
      >
        {props.children}
      </AlertDialogContentPart>
    </>
  );
}

export function AlertDialogTitle(
  props: ComponentProps<typeof AlertDialogTitlePart>,
) {
  const rest = omit(props, "class");
  return (
    <AlertDialogTitlePart
      {...rest}
      class={merged("text-base leading-none font-medium", props.class)}
    />
  );
}
