import { useRef, useState, type RefObject } from "react";
import { useSearch } from "@/features/search/use-search";
import { useSearchTarget } from "@/features/search/use-search-target";
import { SearchResults } from "@/components/search-results";
import { DeleteSettledConversations } from "@/components/delete-settled-conversations";
import { cn } from "@/lib/utils";
import {
  Check,
  ChevronRight,
  FolderPlus,
  ListFilter,
  RotateCcw,
  Settings,
  SquarePen,
  X,
} from "lucide-react";
import type { ConversationList } from "@/features/conversations/use-conversation-list";
import type { ProjectsData } from "@/features/projects/use-projects";
import type { ConversationSummary } from "@/features/conversations/use-conversation-list";
import type { Overlay } from "@/lib/overlay";
import {
  useSidebar,
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
} from "@/components/ui/sidebar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible";

export function ConversationSidebar({
  worktreeBranch,
  list,
  projects,
  activeId,
  onSelect,
  onNewChat,
  searchRef,
  onNavigate,
  onOpen,
}: {
  list: ConversationList;
  projects: ProjectsData;
  /** A worktree conversation's git branch by its ID. */
  worktreeBranch: (id: string) => string | undefined;
  activeId: string | undefined;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  searchRef: RefObject<HTMLInputElement | null>;
  onNavigate: () => void;
  onOpen: (overlay: Overlay) => void;
}) {
  const { setOpenMobile } = useSidebar();
  const [working, setWorking] = useState(false);
  const [settled, setSettled] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const nav = useRef<HTMLElement>(null);
  const search = useSearch(list.query, list.filter);
  const [, setSearchTarget] = useSearchTarget();
  function openResult(id: string, hit?: { entryId: number; branch: number }) {
    setSearchTarget(hit ? { conversation: id, ...hit } : null);
    onSelect(id);
    onNavigate();
  }
  const waiting = list.conversations.filter((row) => row.status === "waiting");
  const rows = [
    ...waiting,
    ...(working
      ? list.conversations.filter((row) => row.status === "working")
      : []),
    ...(settled
      ? list.conversations.filter((row) => row.status === "settled")
      : []),
  ];
  const tabId =
    rows.find((row) => row.id === focused)?.id ??
    rows.find((row) => row.id === activeId)?.id ??
    rows[0]?.id;
  function toggleFilter(id: string) {
    list.setFilter((previous) =>
      previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id],
    );
  }
  function renderConversation(conversation: ConversationSummary) {
    const unread = conversation.unread && activeId !== conversation.id;
    return (
      <SidebarMenuItem key={conversation.id}>
        <SidebarMenuButton
          data-conversation={conversation.id}
          size="lg"
          isActive={activeId === conversation.id}
          aria-current={activeId === conversation.id ? "page" : undefined}
          tabIndex={tabId === conversation.id ? 0 : -1}
          onFocus={() => setFocused(conversation.id)}
          onClick={() => {
            onSelect(conversation.id);
            onNavigate();
          }}
          className="h-auto min-h-16 rounded-none"
        >
          <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
            <span className="sr-only">{conversation.status}. </span>
            <span className="max-w-full truncate pr-20 font-medium text-muted-foreground">
              {list.projectName(conversation.projectId)}
              {worktreeBranch(conversation.id) &&
                ` · ${worktreeBranch(conversation.id)}`}
            </span>
            <span
              className={cn(
                "max-w-full truncate text-base",
                unread && "font-semibold text-foreground",
              )}
            >
              {conversation.title}
            </span>
          </span>
          {unread && <span className="sr-only">Unread answer</span>}
        </SidebarMenuButton>
        <Button
          variant="ghost"
          size="sm"
          className="absolute right-2 top-2 text-sidebar-foreground/60 transition-opacity duration-75 hover:bg-transparent hover:text-sidebar-foreground dark:hover:bg-transparent [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:group-hover/menu-item:opacity-100 [@media(hover:hover)]:group-hover/menu-item:pointer-events-auto [@media(hover:hover)]:group-has-[:focus-visible]/menu-item:opacity-100 [@media(hover:hover)]:group-has-[:focus-visible]/menu-item:pointer-events-auto"
          aria-label={`${conversation.settled ? "Reopen" : "Settle"} ${conversation.title}`}
          onClick={() => list.settle(conversation.id, !conversation.settled)}
        >
          {conversation.settled ? (
            <RotateCcw className="size-4.5" data-icon="inline-start" />
          ) : (
            <Check className="size-4.5" data-icon="inline-start" />
          )}
          {conversation.settled ? "Reopen" : "Settle"}
        </Button>
      </SidebarMenuItem>
    );
  }
  return (
    <Sidebar className="h-dvh">
      <SidebarHeader className="safe-top">
        <div className="flex items-center justify-between px-2 py-4">
          <div className="flex items-center gap-2">
            <img
              src="/icon-192.png"
              alt=""
              aria-hidden="true"
              className="size-10 rounded-lg"
            />
            <strong className="text-lg tracking-tight">alex</strong>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close sidebar"
            className="md:hidden"
            onClick={() => setOpenMobile(false)}
          >
            <X className="size-4.5" />
          </Button>
        </div>
        <div className="flex items-center gap-1">
          <Input
            ref={searchRef}
            type="search"
            aria-label="Search conversations and messages"
            placeholder="Search"
            value={list.query}
            onChange={(event) => list.setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && list.query) {
                event.preventDefault();
                list.setQuery("");
              }
            }}
            className="min-w-0 flex-1 md:text-base"
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Filter by project"
                />
              }
            >
              <ListFilter className="size-4.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-52">
              <DropdownMenuGroup>
                <DropdownMenuCheckboxItem
                  checked={!list.filter.length}
                  closeOnClick={false}
                  onCheckedChange={() => list.setFilter([])}
                >
                  All projects
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={list.filter.includes("none")}
                  closeOnClick={false}
                  onCheckedChange={() => toggleFilter("none")}
                >
                  No project
                </DropdownMenuCheckboxItem>
                {projects.projects.map((project) => (
                  <DropdownMenuCheckboxItem
                    key={project.id}
                    disabled={project.missing}
                    checked={list.filter.includes(project.id)}
                    closeOnClick={false}
                    onCheckedChange={() => toggleFilter(project.id)}
                  >
                    {project.name}
                    {project.missing && " · Folder not found"}
                  </DropdownMenuCheckboxItem>
                ))}
                {projects.projects
                  .filter((project) => project.missing)
                  .map((project) => (
                    <DropdownMenuItem
                      key={project.id}
                      onClick={() => projects.removeProject(project.id)}
                    >
                      Remove {project.name}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Add project"
            onClick={() => onOpen("folder")}
          >
            <FolderPlus className="size-4.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="New chat"
            onClick={() => {
              onNewChat();
              onNavigate();
            }}
          >
            <SquarePen className="size-4.5" />
          </Button>
        </div>
        {!!list.filter.length && (
          <Badge variant="secondary" className="max-w-full self-start">
            {list.filter.length === 1
              ? list.filter[0] === "none"
                ? "No project"
                : list.projectName(list.filter[0] ?? null)
              : `${list.filter.length} projects`}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Clear project filter"
              onClick={() => list.setFilter([])}
            >
              <X className="size-3" />
            </Button>
          </Badge>
        )}
        {projects.projectsLoading && (
          <p role="status" className="text-xs text-muted-foreground">
            Loading projects…
          </p>
        )}
        {projects.projectsError && (
          <p role="alert" className="text-xs text-destructive">
            {projects.projectsError}{" "}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                projects.reloadProjects();
              }}
            >
              Try again
            </Button>
          </p>
        )}
      </SidebarHeader>
      <SidebarContent>
        {search.active ? (
          <nav aria-label="Search results" className="flex min-h-full flex-col">
            <SearchResults
              results={search.results}
              loading={search.loading}
              error={search.error}
              activeId={activeId}
              projectName={list.projectName}
              onOpen={openResult}
              onClear={() => list.setQuery("")}
            />
          </nav>
        ) : (
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Delegate arrow keys from the focused conversation button.
          <nav
            ref={nav}
            aria-label="Conversations"
            className="flex min-h-full flex-col"
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
              const buttons = Array.from(
                nav.current?.querySelectorAll<HTMLButtonElement>(
                  "[data-conversation]",
                ) ?? [],
              );
              const index = buttons.findIndex(
                (button) => button === document.activeElement,
              );
              if (index < 0 || !buttons.length) return;
              event.preventDefault();
              buttons[
                (index +
                  (event.key === "ArrowDown" ? 1 : -1) +
                  buttons.length) %
                  buttons.length
              ]?.focus();
            }}
          >
            <SidebarGroup>
              <SidebarGroupLabel className="text-sm">
                Waiting for you{" "}
                <Badge variant="secondary" className="ml-auto">
                  {waiting.length}
                </Badge>
              </SidebarGroupLabel>
              {!list.loaded ? (
                <div
                  role="status"
                  aria-label="Loading conversations"
                  className="flex flex-col gap-3 p-2"
                >
                  {[0, 1, 2].map((index) => (
                    <Skeleton key={index} className="h-14 w-full" />
                  ))}
                </div>
              ) : (
                <SidebarMenu>{waiting.map(renderConversation)}</SidebarMenu>
              )}
              {list.loaded && !waiting.length && (
                <div className="flex flex-col gap-2 p-2 text-sm text-muted-foreground">
                  <p>
                    {list.hasOlder
                      ? "None waiting in the conversations loaded so far."
                      : list.filter.length
                        ? "No matching conversations waiting on you."
                        : "You’re all caught up."}
                  </p>
                  {!!list.filter.length && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => list.setFilter([])}
                    >
                      Clear filters
                    </Button>
                  )}
                </div>
              )}
            </SidebarGroup>
            <div className="mt-auto">
              {(
                [
                  {
                    name: "Working",
                    status: "working",
                    open: working,
                    setOpen: setWorking,
                  },
                  {
                    name: "Settled",
                    status: "settled",
                    open: settled,
                    setOpen: setSettled,
                  },
                ] satisfies {
                  name: string;
                  status: ConversationSummary["status"];
                  open: boolean;
                  setOpen: (value: boolean) => void;
                }[]
              ).map((group) => (
                <Collapsible
                  key={group.name}
                  open={group.open}
                  onOpenChange={group.setOpen}
                >
                  <SidebarGroup>
                    <CollapsibleTrigger
                      render={
                        <Button
                          variant="ghost"
                          className="w-full justify-start text-base"
                        />
                      }
                    >
                      <ChevronRight
                        data-icon="inline-start"
                        className={cn("size-4.5", group.open && "rotate-90")}
                      />
                      {group.name}
                      <Badge variant="secondary" className="ml-auto">
                        {
                          list.conversations.filter(
                            (row) => row.status === group.status,
                          ).length
                        }
                      </Badge>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      {group.status === "settled" && (
                        <DeleteSettledConversations />
                      )}
                      <SidebarMenu>
                        {list.conversations
                          .filter((row) => row.status === group.status)
                          .map(renderConversation)}
                      </SidebarMenu>
                    </CollapsibleContent>
                  </SidebarGroup>
                </Collapsible>
              ))}
              {(list.hasOlder || list.loadedOlder) && (
                <div className="flex flex-col gap-2 px-2 py-3">
                  <Button
                    variant="outline"
                    className="h-auto min-h-10 w-full whitespace-normal"
                    aria-disabled={list.loadingOlder || !list.hasOlder}
                    aria-busy={list.loadingOlder}
                    onClick={() => void list.loadOlder()}
                  >
                    {list.loadingOlder
                      ? "Loading older conversations…"
                      : list.hasOlder
                        ? "Load older conversations"
                        : "All conversations loaded"}
                  </Button>
                  {list.loadOlderFailed && (
                    <p className="text-sm text-destructive" role="alert">
                      Couldn’t load older conversations. Try again.
                    </p>
                  )}
                </div>
              )}
            </div>
          </nav>
        )}
      </SidebarContent>
      <SidebarFooter className="safe-bottom">
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open settings"
            aria-haspopup="dialog"
            onClick={() => onOpen("settings")}
          >
            <Settings className="size-4.5" />
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
