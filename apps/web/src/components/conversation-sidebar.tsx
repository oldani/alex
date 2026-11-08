import { useRef, useState, type RefObject } from "react";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  ChevronRight,
  FolderPlus,
  ListFilter,
  Settings,
  SquarePen,
  X,
} from "lucide-react";
import type { ConversationWorkspace } from "@/features/conversations/use-conversation-workspace";
import type { ConversationSummary } from "@alex/protocol";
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
  ws,
  searchRef,
  onNavigate,
  onOpen,
}: {
  ws: ConversationWorkspace;
  searchRef: RefObject<HTMLInputElement | null>;
  onNavigate: () => void;
  onOpen: (overlay: Overlay) => void;
}) {
  const { setOpenMobile } = useSidebar();
  const [projectError, setProjectError] = useState("");
  const [working, setWorking] = useState(false);
  const [settled, setSettled] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const list = useRef<HTMLElement>(null);
  const waiting = ws.visible.filter((row) => row.status === "waiting");
  const rows = [
    ...waiting,
    ...(working ? ws.visible.filter((row) => row.status === "working") : []),
    ...(settled ? ws.visible.filter((row) => row.status === "settled") : []),
  ];
  const tabId =
    rows.find((row) => row.id === focused)?.id ??
    rows.find((row) => row.id === ws.conversation?.id)?.id ??
    rows[0]?.id;
  function toggleFilter(id: string) {
    ws.setFilter((previous) =>
      previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id],
    );
  }
  function renderConversation(conversation: ConversationSummary) {
    return (
      <SidebarMenuItem key={conversation.id}>
        <SidebarMenuButton
          data-conversation={conversation.id}
          size="lg"
          isActive={ws.conversation?.id === conversation.id}
          aria-current={
            ws.conversation?.id === conversation.id ? "page" : undefined
          }
          tabIndex={tabId === conversation.id ? 0 : -1}
          onFocus={() => setFocused(conversation.id)}
          onClick={() => {
            ws.select(conversation.id);
            onNavigate();
          }}
          className="h-auto min-h-16"
        >
          <span
            role="img"
            aria-label={conversation.status}
            className={cn(
              "size-2 shrink-0 rounded-full",
              conversation.status === "working"
                ? "bg-foreground"
                : conversation.status === "waiting"
                  ? "border-2 border-foreground"
                  : "bg-muted-foreground/40",
            )}
          />
          <span className="flex min-w-0 flex-col items-start gap-1">
            <strong>{ws.projectName(conversation.projectId)}</strong>
            <span className="max-w-full truncate">{conversation.title}</span>
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }
  return (
    <Sidebar className="h-dvh">
      <SidebarHeader className="safe-top">
        <div className="flex items-center justify-between px-2 py-4">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="relative grid size-7 place-items-center rounded-lg bg-foreground text-2xl font-semibold text-background"
            >
              a
              <span className="absolute -right-1 -top-2 text-sm text-foreground">
                ✳
              </span>
            </span>
            <strong className="text-lg tracking-tight">alex</strong>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close sidebar"
            className="md:hidden"
            onClick={() => setOpenMobile(false)}
          >
            <X />
          </Button>
        </div>
        <div className="flex items-center gap-1">
          <Input
            ref={searchRef}
            aria-label="Search conversations"
            placeholder="Search"
            value={ws.query}
            onChange={(event) => ws.setQuery(event.target.value)}
            className="min-w-0 flex-1"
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
              <ListFilter />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-52">
              <DropdownMenuGroup>
                <DropdownMenuCheckboxItem
                  checked={!ws.filter.length}
                  closeOnClick={false}
                  onCheckedChange={() => ws.setFilter([])}
                >
                  All projects
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={ws.filter.includes("none")}
                  closeOnClick={false}
                  onCheckedChange={() => toggleFilter("none")}
                >
                  No project
                </DropdownMenuCheckboxItem>
                {ws.projects.map((project) => (
                  <DropdownMenuCheckboxItem
                    key={project.id}
                    disabled={project.missing}
                    checked={ws.filter.includes(project.id)}
                    closeOnClick={false}
                    onCheckedChange={() => toggleFilter(project.id)}
                  >
                    {project.name}
                    {project.missing && " · Folder not found"}
                  </DropdownMenuCheckboxItem>
                ))}
                {ws.projects
                  .filter((project) => project.missing)
                  .map((project) => (
                    <DropdownMenuItem
                      key={project.id}
                      onClick={() => {
                        void ws
                          .removeProject(project.id)
                          .catch((reason) =>
                            setProjectError(errorMessage(reason)),
                          );
                      }}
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
            <FolderPlus />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="New chat"
            onClick={() => {
              ws.newChat();
              onNavigate();
            }}
          >
            <SquarePen />
          </Button>
        </div>
        {!!ws.filter.length && (
          <Badge variant="secondary" className="max-w-full self-start">
            {ws.filter.length === 1
              ? ws.projectName(ws.filter[0] ?? null)
              : `${ws.filter.length} projects`}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Clear project filter"
              onClick={() => ws.setFilter([])}
            >
              <X />
            </Button>
          </Badge>
        )}
        {ws.projectsLoading && (
          <p role="status" className="text-xs text-muted-foreground">
            Loading projects…
          </p>
        )}
        {(projectError || ws.projectsError) && (
          <p role="alert" className="text-xs text-destructive">
            {projectError || ws.projectsError}{" "}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setProjectError("");
                ws.reloadProjects();
              }}
            >
              Try again
            </Button>
          </p>
        )}
      </SidebarHeader>
      <SidebarContent>
        <nav
          ref={list}
          aria-label="Conversations"
          className="flex min-h-full flex-col"
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            const buttons = Array.from(
              list.current?.querySelectorAll<HTMLButtonElement>(
                "[data-conversation]",
              ) ?? [],
            );
            const index = buttons.findIndex(
              (button) => button === document.activeElement,
            );
            if (index < 0 || !buttons.length) return;
            event.preventDefault();
            buttons[
              (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
                buttons.length
            ]?.focus();
          }}
        >
          <SidebarGroup>
            <SidebarGroupLabel>
              Waiting for you{" "}
              <Badge variant="secondary" className="ml-auto">
                {waiting.length}
              </Badge>
            </SidebarGroupLabel>
            {!ws.loaded ? (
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
            {ws.loaded && !waiting.length && (
              <div className="flex flex-col gap-2 p-2 text-xs text-muted-foreground">
                <p>
                  {ws.query || ws.filter.length
                    ? "No matching conversations waiting on you."
                    : "You’re all caught up."}
                </p>
                {(ws.query || !!ws.filter.length) && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      ws.setQuery("");
                      ws.setFilter([]);
                    }}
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
                        className="w-full justify-start"
                      />
                    }
                  >
                    <ChevronRight
                      data-icon="inline-start"
                      className={group.open ? "rotate-90" : ""}
                    />
                    {group.name}
                    <Badge variant="secondary" className="ml-auto">
                      {
                        ws.visible.filter((row) => row.status === group.status)
                          .length
                      }
                    </Badge>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <SidebarMenu>
                      {ws.visible
                        .filter((row) => row.status === group.status)
                        .map(renderConversation)}
                    </SidebarMenu>
                  </CollapsibleContent>
                </SidebarGroup>
              </Collapsible>
            ))}
          </div>
        </nav>
      </SidebarContent>
      <SidebarFooter className="safe-bottom">
        <div className="flex items-center justify-between gap-2">
          <Badge variant="outline">Local environment</Badge>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open settings"
            aria-haspopup="dialog"
            onClick={() => onOpen("settings")}
          >
            <Settings />
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
