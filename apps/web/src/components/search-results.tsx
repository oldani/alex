import type { SearchResults as Results } from "@plugins/search/contract";
import { snippetParts } from "@/features/search/snippet";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/** A snippet with its matches in `<mark>`, rendered as text (never HTML). */
function Snippet({ text }: { text: string }) {
  return (
    <span className="line-clamp-3 text-sm text-muted-foreground">
      {snippetParts(text).map((part) =>
        part.match ? (
          <mark
            key={part.at}
            className="rounded-sm bg-primary/20 text-foreground"
          >
            {part.text}
          </mark>
        ) : (
          <span key={part.at}>{part.text}</span>
        ),
      )}
    </span>
  );
}

/** The sidebar while searching: matching conversations, then message hits. */
export function SearchResults({
  results,
  loading,
  error,
  activeId,
  projectName,
  onOpen,
  onClear,
}: {
  results: Results | undefined;
  loading: boolean;
  error: string | undefined;
  activeId: string | undefined;
  projectName: (id: string | null) => string;
  onOpen: (
    conversation: string,
    hit?: { entryId: number; branch: number },
  ) => void;
  onClear: () => void;
}) {
  if (error)
    return (
      <p role="alert" className="p-4 text-xs text-destructive">
        {error}
      </p>
    );
  if (!results)
    return (
      <div
        role="status"
        aria-label="Searching"
        className="flex flex-col gap-3 p-2"
      >
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-14 w-full" />
        ))}
      </div>
    );
  // Self-contained: results come from the whole catalog, scoped by the server, not the sidebar's newest rows.
  const { conversations, messages } = results;
  if (!conversations.length && !messages.length)
    return (
      <div
        role="status"
        className="flex flex-col gap-2 p-4 text-xs text-muted-foreground"
      >
        <p>No conversations or messages match.</p>
        <Button variant="outline" size="sm" onClick={onClear}>
          Clear search
        </Button>
      </div>
    );
  return (
    <div aria-busy={loading} className={loading ? "opacity-70" : undefined}>
      {!!conversations.length && (
        <SidebarGroup>
          <SidebarGroupLabel>Conversations</SidebarGroupLabel>
          <SidebarMenu>
            {conversations.map((row) => (
              <SidebarMenuItem key={row.id}>
                <SidebarMenuButton
                  size="lg"
                  isActive={activeId === row.id}
                  className="h-auto min-h-14"
                  onClick={() => onOpen(row.id)}
                >
                  <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                    <strong>{projectName(row.projectId)}</strong>
                    <span className="max-w-full truncate text-base">
                      {row.title}
                    </span>
                  </span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      )}
      {!!messages.length && (
        <SidebarGroup>
          <SidebarGroupLabel>Messages</SidebarGroupLabel>
          <SidebarMenu>
            {messages.map((hit) => (
              <SidebarMenuItem key={`${hit.conversation}:${hit.entryId}`}>
                <SidebarMenuButton
                  size="lg"
                  className="h-auto min-h-14 items-start py-2"
                  onClick={() =>
                    onOpen(hit.conversation, {
                      entryId: hit.entryId,
                      branch: hit.branch,
                    })
                  }
                >
                  <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                    <span className="flex max-w-full items-baseline gap-1">
                      <strong className="truncate text-base">
                        {hit.title}
                      </strong>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {hit.role === "user" ? "· You" : "· Alex"}
                      </span>
                    </span>
                    <span className="max-w-full truncate text-xs text-muted-foreground">
                      {projectName(hit.projectId)}
                    </span>
                    <Snippet text={hit.snippet} />
                  </span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
          {results.more && (
            <p className="px-2 pt-2 text-xs text-muted-foreground">
              Showing the best 40 matches. Add words to narrow the search.
            </p>
          )}
        </SidebarGroup>
      )}
    </div>
  );
}
