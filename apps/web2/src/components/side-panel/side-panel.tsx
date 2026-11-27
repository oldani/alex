import { CircleDashed } from "@lucide/solid";
import { EmptyState } from "@/components/ui/empty-state";

/** Files and changes for the selected project's checkout. */
export function SidePanel(_props: { conversationId: string | undefined }) {
  return (
    <EmptyState
      class="flex-1"
      icon={<CircleDashed />}
      title="No project"
      description="Files and changes appear here once this conversation has a project."
    />
  );
}
