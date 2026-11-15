import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { ItemGroup, ItemSeparator } from "@/components/ui/item";

/** A titled list of `Item`s in one bordered group, with an optional header action and note. */
export function SettingsSection({
  title,
  action,
  description,
  children,
}: {
  title?: ReactNode;
  action?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  const rows = Children.toArray(children);
  return (
    <section className="flex flex-col gap-2">
      {(title || action) && (
        <div className="flex min-h-8 items-center justify-between gap-2 px-1">
          <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
          {action}
        </div>
      )}
      <ItemGroup className="gap-0 overflow-hidden rounded-2xl border bg-card">
        {rows.map((row, i) => (
          <Fragment key={isValidElement(row) ? row.key : i}>
            {i > 0 && <ItemSeparator className="my-0" />}
            {row}
          </Fragment>
        ))}
      </ItemGroup>
      {description && (
        <p className="px-1 text-sm text-muted-foreground">{description}</p>
      )}
    </section>
  );
}
