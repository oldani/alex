import { type ReactNode, useId } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

/** A titled card of rows, with an optional header action and a footnote. */
export function SettingsGroup({
  header,
  action,
  footer,
  children,
}: {
  header?: ReactNode | undefined;
  action?: ReactNode | undefined;
  footer?: ReactNode | undefined;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      {(header || action) && (
        <div className="flex min-h-7 items-end justify-between gap-2 px-4">
          <h3 className="text-xs font-medium text-muted-foreground">
            {header}
          </h3>
          {action}
        </div>
      )}
      <div className="overflow-hidden rounded-2xl bg-background ring-1 ring-border/60 dark:bg-card dark:ring-0 [&>*+*]:border-t [&>*+*]:border-border/70">
        {children}
      </div>
      {footer && (
        <div className="px-4 text-xs leading-relaxed text-muted-foreground">
          {footer}
        </div>
      )}
    </section>
  );
}

/** A small header button, so adding never costs a full row. */
export function SettingsAddButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean | undefined;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="-mr-2 -mb-1 text-primary hover:text-primary dark:text-chart-2"
    >
      <Plus data-icon="inline-start" />
      Add
    </Button>
  );
}

/**
 * One line in a group. With `onClick` the row opens something (a chevron shows unless it has a
 * `tone` or `trailing`); `trailing` sits beside the tap area, never inside it.
 */
export function SettingsRow({
  icon,
  label,
  detail,
  value,
  onClick,
  trailing,
  tone,
  disabled,
}: {
  icon?: ReactNode | undefined;
  label: ReactNode;
  detail?: ReactNode | undefined;
  value?: ReactNode | undefined;
  onClick?: (() => void) | undefined;
  trailing?: ReactNode | undefined;
  tone?: "destructive" | "primary" | undefined;
  disabled?: boolean | undefined;
}) {
  const body = (
    <>
      {icon && (
        <span className="flex shrink-0 items-center text-muted-foreground">
          {icon}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-2.5 text-left">
        <span
          className={cn(
            "truncate text-[15px] leading-5",
            tone === "destructive" && "text-destructive",
            tone === "primary" && "font-medium text-primary dark:text-chart-2",
          )}
        >
          {label}
        </span>
        {detail && (
          <span className="line-clamp-2 text-xs text-muted-foreground">
            {detail}
          </span>
        )}
      </span>
      {value && (
        <span className="max-w-[45%] shrink-0 truncate text-sm text-muted-foreground">
          {value}
        </span>
      )}
      {onClick && !tone && !trailing && (
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground/60"
        />
      )}
    </>
  );
  return (
    <div className="relative flex min-h-11 items-center gap-1 pr-2">
      {onClick ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onClick}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 self-stretch pr-2 pl-4 outline-none transition-colors duration-100 ease-out focus-visible:bg-muted active:bg-muted disabled:opacity-50 [@media(hover:hover)]:hover:bg-muted/60"
        >
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3 pr-2 pl-4">
          {body}
        </div>
      )}
      {trailing}
    </div>
  );
}

/** A one-tap action at the end of a row: remove, sign out. */
export function SettingsRowAction({
  label,
  icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean | undefined;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="shrink-0 rounded-full text-muted-foreground hover:text-destructive active:text-destructive"
    >
      {icon}
    </Button>
  );
}

export function SettingsSwitch({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean | undefined;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative mr-2 inline-flex h-[26px] w-[44px] shrink-0 items-center rounded-full p-0.5 outline-none transition-colors duration-150 ease-out focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50",
        checked ? "bg-primary" : "bg-input",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-[22px] rounded-full bg-white shadow-sm transition-transform duration-150 ease-out",
          checked && "translate-x-[18px]",
        )}
      />
    </button>
  );
}

/** A row that is only a label and a switch. */
export function SettingsSwitchRow({
  label,
  detail,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  detail?: ReactNode | undefined;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean | undefined;
}) {
  return (
    <SettingsRow
      label={label}
      detail={detail}
      trailing={
        <SettingsSwitch
          label={label}
          checked={checked}
          onChange={onChange}
          disabled={disabled}
        />
      }
    />
  );
}

/**
 * One of a few options, as native radios. `pills` sits them in one rounded track with the
 * active one filled; `chips` gives each its own outline, with the active one solid.
 */
export function SettingsPills<T extends string>({
  label,
  value,
  options,
  onChange,
  look = "pills",
}: {
  label: string;
  value: T;
  /** In display order; a level a model lacks is simply left out. */
  options: Partial<Record<T, string>>;
  onChange: (next: T) => void;
  look?: "pills" | "chips" | undefined;
}) {
  const name = useId();
  return (
    <fieldset
      className={cn(
        "flex",
        look === "pills"
          ? "self-start rounded-full border bg-background p-0.5 dark:bg-input/30"
          : "flex-wrap gap-1",
      )}
    >
      <legend className="sr-only">{label}</legend>
      {(Object.entries(options) as [T, string][]).map(([option, text]) => (
        <label
          key={option}
          className={cn(
            "flex h-7 cursor-pointer items-center rounded-full px-3 text-[13px] text-muted-foreground transition-colors duration-150 ease-out has-checked:font-medium has-focus-visible:ring-3 has-focus-visible:ring-ring/40",
            look === "pills"
              ? "has-checked:bg-primary has-checked:text-primary-foreground [@media(hover:hover)]:hover:text-foreground"
              : "border font-medium has-checked:border-foreground has-checked:bg-foreground has-checked:text-background",
          )}
        >
          <input
            type="radio"
            name={name}
            value={option}
            checked={option === value}
            onChange={() => onChange(option)}
            className="sr-only"
          />
          {text}
        </label>
      ))}
    </fieldset>
  );
}

/** A provider's monogram, with a dot while it is connected (red when it needs attention). */
export function ProviderMark({
  name,
  status,
  className,
}: {
  name: string;
  status?: "connected" | "error" | undefined;
  className?: string | undefined;
}) {
  const words = name.split(/\s+/).filter(Boolean);
  const mark =
    words.length > 1
      ? `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`
      : name.slice(0, 1);
  return (
    <span className="relative shrink-0">
      <span
        aria-hidden="true"
        className={cn(
          "flex size-8 items-center justify-center rounded-lg bg-muted text-xs font-semibold text-foreground/80 uppercase",
          className,
        )}
      >
        {mark}
      </span>
      {status && (
        <span
          role="img"
          aria-label={status === "error" ? "Needs attention" : "Connected"}
          className={cn(
            "absolute -right-0.5 -bottom-0.5 size-3 rounded-full ring-2 ring-background dark:ring-card",
            status === "error" ? "bg-destructive" : "bg-emerald-500",
          )}
        />
      )}
    </span>
  );
}

export function SettingsConfirm({
  open,
  title,
  description,
  action,
  pending,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  action: string;
  pending?: boolean | undefined;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" size="lg" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            size="lg"
            disabled={pending}
            onClick={onConfirm}
          >
            {action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
/** "2 hours ago", "yesterday": how settings show when something was last used. */
export function timeAgo(time: number, now = Date.now()) {
  const seconds = (time - now) / 1000;
  if (seconds > -60) return "just now";
  if (seconds > -3600)
    return relative.format(Math.round(seconds / 60), "minute");
  if (seconds > -86400)
    return relative.format(Math.round(seconds / 3600), "hour");
  if (seconds > -86400 * 30)
    return relative.format(Math.round(seconds / 86400), "day");
  if (seconds > -86400 * 365)
    return relative.format(Math.round(seconds / (86400 * 30)), "month");
  return relative.format(Math.round(seconds / (86400 * 365)), "year");
}
