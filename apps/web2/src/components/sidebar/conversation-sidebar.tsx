import {
  ChevronRight,
  FolderPlus,
  Settings,
  SquarePen,
  X,
} from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createSignal, For, onSettled, Show, useContext } from "solid-js";
import { LayoutContext } from "@/components/layout/layout-context";
import { Badge } from "@/components/ui/badge";
import { BrandMark } from "@/components/ui/brand-mark";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { IconButton } from "@/components/ui/icon-button";
import { SectionLabel } from "@/components/ui/section-label";
import { AppStateContext, type SidebarRow } from "@/state/app-state";
import { ConversationRow } from "./conversation-row";

export function ConversationSidebar() {
  const state = useContext(AppStateContext);
  const layout = useContext(LayoutContext);
  const navigate = useNavigate();
  const location = useLocation();
  const selected = () => /^\/c\/([^/]+)/.exec(location.pathname)?.[1];
  const open = (id: string) => {
    navigate(`/c/${id}`);
    layout.closeSidebarOnPhone();
  };
  const list = () => state.data.conversations.list();
  return (
    <>
      <div class="flex h-12 shrink-0 items-center gap-1 px-3">
        <BrandMark />
        <span class="ms-1.5 text-base font-semibold">alex</span>
        <span class="flex-1" />
        <IconButton
          label="Add project"
          onClick={() => state.dialogs.openAddProject()}
        >
          <FolderPlus />
        </IconButton>
        <IconButton
          label="New conversation"
          onClick={() => {
            state.newConversation();
            navigate(location.pathname === "/" ? `/${location.search}` : "/");
            layout.closeSidebarOnPhone();
            state.composer.focus();
          }}
        >
          <SquarePen />
        </IconButton>
        <Show when={layout.isPhone()}>
          <IconButton
            label="Close menu"
            onClick={() => layout.closeSidebarOnPhone()}
          >
            <X />
          </IconButton>
        </Show>
      </div>
      <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-auto overscroll-contain px-2 pb-3">
        <section aria-labelledby="needs-you">
          <div class="flex h-8 items-center gap-2 px-2">
            <SectionLabel>
              <span id="needs-you">Needs you</span>
            </SectionLabel>
            <span class="flex-1" />
            <Badge tone="attention">{state.groups().attention.length}</Badge>
          </div>
          <Rows
            rows={state.groups().attention}
            selected={selected()}
            onOpen={open}
            empty="Nothing is waiting on you."
          />
        </section>
        {/* Working and Settled sit at the bottom, closed until opened: Needs you is what matters first. */}
        <div class="mt-auto flex flex-col gap-3">
          <Section
            label="Working"
            count={state.groups().working.length}
            open={state.sections.open("working")}
            onOpenChange={(value) => state.sections.setOpen("working", value)}
          >
            <Rows
              rows={state.groups().working}
              selected={selected()}
              onOpen={open}
              empty="Nothing running right now."
            />
          </Section>
          <Section
            label="Settled"
            count={state.groups().settled.length}
            open={state.sections.open("settled")}
            onOpenChange={(value) => state.sections.setOpen("settled", value)}
          >
            <Rows
              rows={state.groups().settled}
              selected={selected()}
              onOpen={open}
            />
            <Show when={list()?.moreAfter}>
              <LoadOlder load={() => state.data.conversations.loadOlder()} />
            </Show>
          </Section>
        </div>
      </div>
      <div class="shrink-0 border-t border-sidebar-border px-3 py-2.5 pb-safe">
        <Button
          variant="ghost"
          iconSide="start"
          onClick={() => state.dialogs.openSettings()}
          id="open-settings"
        >
          <Settings />
          Settings
        </Button>
      </div>
    </>
  );
}

function Section(props: {
  label: string;
  count: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: JSX.Element;
}) {
  return (
    <Collapsible open={props.open} onOpenChange={props.onOpenChange}>
      <CollapsibleTrigger class="group flex h-8 w-full cursor-default items-center gap-2 rounded-xl px-2 text-start outline-none transition-hover hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/30">
        <SectionLabel>{props.label}</SectionLabel>
        <ChevronRight
          size={12}
          class="text-muted-foreground transition-[rotate] duration-200 ease-out group-data-open:rotate-90"
        />
        <span class="flex-1" />
        <span class="font-mono text-xs text-subtle-foreground tabular-nums">
          {props.count}
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel>{props.children}</CollapsiblePanel>
    </Collapsible>
  );
}

function Rows(props: {
  rows: readonly SidebarRow[];
  selected: string | undefined;
  onOpen: (id: string) => void;
  empty?: string;
}) {
  return (
    <ul class="flex flex-col gap-px">
      <For
        each={props.rows}
        keyed={(entry) => entry.row.id}
        fallback={
          <Show when={props.empty}>
            <li class="px-3 py-2 text-xs text-muted-foreground">
              {props.empty}
            </li>
          </Show>
        }
      >
        {(entry) => (
          <li>
            <ConversationRow
              entry={entry()}
              selected={props.selected === entry().row.id}
              onOpen={props.onOpen}
            />
          </li>
        )}
      </For>
    </ul>
  );
}

/** Loads the next page while its sentinel scrolls into view. */
function LoadOlder(props: { load: () => Promise<unknown> }) {
  const [failed, setFailed] = createSignal(false);
  let sentinel: HTMLDivElement | undefined;
  let loading = false;
  const load = async () => {
    if (loading) return;
    loading = true;
    setFailed(false);
    try {
      await props.load();
    } catch {
      setFailed(true);
    } finally {
      loading = false;
    }
  };
  onSettled(() => {
    if (!sentinel) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !failed())
        void load();
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  });
  return (
    <div ref={(element) => (sentinel = element)} class="px-3 py-2">
      <Show when={failed()}>
        <p
          role="alert"
          class="flex items-center gap-2 text-xs text-muted-foreground"
        >
          Couldn't load older conversations.
          <Button variant="ghost" size="xs" onClick={() => void load()}>
            Retry
          </Button>
        </p>
      </Show>
    </div>
  );
}
