import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { ItemGroup, ItemSeparator } from "@/components/ui/item";

/**
 * A titled card of `Item` rows: small header with an optional action, compact rows, and a
 * footnote. The card sets the rows' size and type, so pages compose plain `Item`s.
 */
export function SettingsGroup({
  title,
  action,
  description,
  className,
  children,
}: {
  title?: ReactNode;
  action?: ReactNode;
  description?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const rows = Children.toArray(children);
  return (
    <section className="flex flex-col gap-1.5">
      {(title || action) && (
        <div className="flex min-h-7 items-end justify-between gap-2 px-4">
          <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
          {action}
        </div>
      )}
      <ItemGroup
        className={cn(
          "gap-0 overflow-hidden rounded-2xl bg-background ring-1 ring-border/60 dark:bg-card dark:ring-0",
          "*:data-[slot=item]:min-h-11 *:data-[slot=item]:gap-3 *:data-[slot=item]:rounded-none *:data-[slot=item]:border-0 *:data-[slot=item]:px-4 *:data-[slot=item]:py-2.5",
          "**:data-[slot=item-title]:text-[15px] **:data-[slot=item-title]:font-normal **:data-[slot=item-description]:text-xs",
          className,
        )}
      >
        {rows.map((row, i) => (
          <Fragment key={isValidElement(row) ? row.key : i}>
            {i > 0 && <ItemSeparator className="my-0 bg-border/70" />}
            {row}
          </Fragment>
        ))}
      </ItemGroup>
      {description && (
        <div className="px-4 text-xs leading-relaxed text-muted-foreground">
          {description}
        </div>
      )}
    </section>
  );
}

/** Classes for an `Item` rendered as a button: full-row tap target with a pressed state. */
export const itemButton =
  "w-full text-left outline-none transition-colors duration-100 ease-out focus-visible:bg-muted active:bg-muted disabled:opacity-50 [@media(hover:hover)]:hover:bg-muted/60";

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
/** "2 hours ago", "yesterday": when something was last used. */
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

/** The header's add button: small, so adding never costs a full row. */
export function AddButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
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
