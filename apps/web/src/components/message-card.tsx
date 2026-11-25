import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useIsMobile } from "@/hooks/use-mobile";

/** A bordered, collapsible card in a message: open on a desktop, collapsed on a phone, with a 44px trigger. */
export function MessageCard({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  const mobile = useIsMobile();
  return (
    <Collapsible
      // Read once the screen size is known: collapsed on a phone, open on a desktop.
      key={String(mobile)}
      defaultOpen={!mobile}
      className="rounded-lg border bg-background text-base whitespace-normal"
    >
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center gap-2 px-3 text-start font-medium">
        {icon}
        <span className="flex-1">{title}</span>
        <ChevronDown className="size-4 transition-transform group-data-[panel-open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-x-auto border-t px-3 py-2">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
