import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * A titled card of rows with a small header and footnote. It sizes its direct `Item` and
 * `Button` children as compact rows, so pages compose plain shadcn components.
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
  return (
    <section className="flex flex-col gap-1.5">
      {(title || action) && (
        <div className="flex min-h-7 items-end justify-between gap-2 px-4">
          <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
          {action}
        </div>
      )}
      <div
        className={cn(
          "flex flex-col overflow-hidden rounded-2xl bg-background ring-1 ring-border/60 dark:bg-card dark:ring-0",
          "*:data-[slot=item]:min-h-11 *:data-[slot=item]:gap-3 *:data-[slot=item]:rounded-none *:data-[slot=item]:px-4 *:data-[slot=item]:py-2.5",
          "**:data-[slot=item-title]:text-[15px] **:data-[slot=item-title]:font-normal **:data-[slot=item-description]:text-xs",
          "*:not-first:border-t-border/70 [&>button]:text-left [&>button]:hover:bg-muted/60 [&>button]:active:bg-muted",
          "*:data-[slot=button]:h-11 *:data-[slot=button]:justify-start *:data-[slot=button]:rounded-none *:data-[slot=button]:px-4 *:data-[slot=button]:text-[15px] *:data-[slot=button]:font-normal",
          className,
        )}
      >
        {children}
      </div>
      {description && (
        <div className="px-4 text-xs leading-relaxed text-muted-foreground">
          {description}
        </div>
      )}
    </section>
  );
}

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
