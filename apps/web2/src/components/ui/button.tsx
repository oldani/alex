import { LucideProvider } from "@lucide/solid";
import { Button as ButtonPart } from "@ui-sdk/solid/button";
import { omit, type ComponentProps } from "solid-js";
import { merged } from "./styles";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "icon";
export type ButtonSize = "xs" | "sm" | "default" | "lg";

const base = [
  "inline-flex shrink-0 cursor-default items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl border border-transparent font-medium select-none",
  "transition-press motion-safe:active:not-disabled:not-data-disabled:scale-97",
  "outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30",
  "disabled:opacity-50 data-disabled:opacity-50 pointer-coarse:min-h-11",
].join(" ");

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground hover:not-disabled:not-data-disabled:bg-primary/90",
  secondary:
    "bg-secondary text-secondary-foreground hover:not-disabled:not-data-disabled:bg-secondary/80",
  ghost:
    "text-subtle-foreground hover:not-disabled:not-data-disabled:bg-accent hover:not-disabled:not-data-disabled:text-accent-foreground",
  icon: "text-subtle-foreground hover:not-disabled:not-data-disabled:bg-accent hover:not-disabled:not-data-disabled:text-accent-foreground",
};

const sizes: Record<ButtonSize, string> = {
  xs: "h-6 px-2 text-xs",
  sm: "h-7 px-2.5 text-sm",
  default: "h-8 px-3 text-sm",
  lg: "h-9 px-4 text-sm",
};
const iconSizes: Record<ButtonSize, string> = {
  xs: "size-6 pointer-coarse:min-w-11",
  sm: "size-7 pointer-coarse:min-w-11",
  default: "size-8 pointer-coarse:min-w-11",
  lg: "size-9 pointer-coarse:min-w-11",
};
const trimmed: Record<ButtonSize, { start: string; end: string }> = {
  xs: { start: "ps-1.5", end: "pe-1.5" },
  sm: { start: "ps-2", end: "pe-2" },
  default: { start: "ps-2.5", end: "pe-2.5" },
  lg: { start: "ps-3.5", end: "pe-3.5" },
};

export type ButtonStyle = {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
  /** The side an icon sits on: its padding is 2px shorter. */
  iconSide?: "start" | "end" | undefined;
};

export function buttonClass(style: ButtonStyle) {
  const size = style.size ?? "default";
  const variant = style.variant ?? "secondary";
  return [
    base,
    variants[variant],
    variant === "icon" ? iconSizes[size] : sizes[size],
    variant !== "icon" && style.iconSide ? trimmed[size][style.iconSide] : "",
  ].join(" ");
}

export const iconStroke = (size: ButtonSize | undefined) =>
  size === "xs" ? 12 : 16;

export type ButtonProps = ComponentProps<typeof ButtonPart> & ButtonStyle;

export function Button(props: ButtonProps) {
  const rest = omit(props, "variant", "size", "iconSide", "class", "children");
  return (
    <ButtonPart
      {...rest}
      class={merged(
        buttonClass({
          variant: props.variant,
          size: props.size,
          iconSide: props.iconSide,
        }),
        props.class,
      )}
    >
      <LucideProvider
        size={iconStroke(props.size)}
        strokeWidth={2}
        absoluteStrokeWidth
      >
        {props.children as never}
      </LucideProvider>
    </ButtonPart>
  );
}

/** A Button with no Reef look, for rows and other controls that draw their own. */
export const UnstyledButton = ButtonPart;
