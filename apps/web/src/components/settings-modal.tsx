import {
  type PointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  ChevronLeft,
  FolderGit2,
  Plug,
  Settings2,
  Smartphone,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "cn";
import { useWatch } from "@earendil-works/chord/react";
import { Devices } from "@plugins/devices/contract";
import { useContract } from "@/lib/chord";
import type { ProjectsData } from "@/features/projects/use-projects";
import { useProviders } from "@/features/providers/use-providers";
import { clampThinking, findModel } from "@/features/providers/model-selection";
import {
  SettingsNavContext,
  type SettingsNav,
  type SettingsRoute,
  type SettingsSection,
} from "@/features/settings/navigation";
import { useUndo } from "@/features/settings/use-undo";
import { GeneralSettings } from "@/components/general-settings";
import { ProviderPage, ProviderSettings } from "@/components/provider-settings";
import { ProviderSignIn } from "@/components/provider-sign-in";
import { ProjectSettings } from "@/components/project-settings";
import {
  AddDevicePage,
  DevicePage,
  DevicesSettings,
} from "@/components/devices-settings";
import { SettingsGroup, SettingsRow } from "@/components/settings-list";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog";

const sections: { id: SettingsSection; label: string; Icon: LucideIcon }[] = [
  { id: "general", label: "General", Icon: Settings2 },
  { id: "providers", label: "Providers", Icon: Plug },
  { id: "projects", label: "Projects", Icon: FolderGit2 },
  { id: "devices", label: "Devices", Icon: Smartphone },
];
const labelOf = (id: SettingsSection) =>
  sections.find((s) => s.id === id)?.label ?? "";

// Two panes from the same width as the app's mobile breakpoint.
const wideQuery = "(min-width: 768px)";
function useWide() {
  return useSyncExternalStore(
    (notify) => {
      const media = matchMedia(wideQuery);
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    () => matchMedia(wideQuery).matches,
  );
}

type Props = {
  section: SettingsSection | null;
  setSection: (value: SettingsSection | null) => void;
  projects: ProjectsData;
  onAddProject: () => void;
};

/**
 * Settings as a navigation stack. A phone shows the section list, then pages that slide in;
 * a wider screen shows the sections in a sidebar beside the open one. Escape and the back
 * button leave one page at a time.
 */
export function SettingsModal({
  open,
  setOpen,
  ...props
}: Props & { open: boolean; setOpen: (value: boolean) => void }) {
  const back = useRef<() => boolean>(() => false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (!next && details.reason === "escape-key" && back.current()) {
          details.cancel();
          return;
        }
        setOpen(next);
      }}
    >
      <DialogPortal>
        <DialogOverlay className="max-md:hidden" />
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          className="fixed inset-0 z-50 flex overflow-hidden bg-muted text-foreground outline-none duration-200 ease-out data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 max-md:data-open:slide-in-from-bottom-4 max-md:data-closed:slide-out-to-bottom-4 md:inset-auto md:top-1/2 md:left-1/2 md:h-[min(640px,calc(100dvh-4rem))] md:w-[min(880px,calc(100vw-4rem))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-3xl md:shadow-2xl md:ring-1 md:ring-foreground/10 md:data-open:zoom-in-95 md:data-closed:zoom-out-95 dark:bg-background"
        >
          <DialogTitle className="sr-only">Settings</DialogTitle>
          <SettingsStack {...props} close={() => setOpen(false)} back={back} />
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  );
}

type Entry = { uid: number; route: SettingsRoute; title: string };
let uid = 0;
const entry = (route: SettingsRoute, title: string): Entry => ({
  uid: ++uid,
  route,
  title,
});
const sectionEntry = (id: SettingsSection) =>
  entry({ kind: "section", id }, labelOf(id));
const rootEntry = () => entry({ kind: "root" }, "Settings");
/** The pages a fresh stack starts with: the section list on a phone, and the open section. */
function initial(section: SettingsSection | null, wide: boolean) {
  if (wide) return [sectionEntry(section ?? "general")];
  return section ? [rootEntry(), sectionEntry(section)] : [rootEntry()];
}

function SettingsStack({
  section,
  setSection,
  projects,
  onAddProject,
  close,
  back,
}: Props & { close: () => void; back: RefObject<() => boolean> }) {
  const wide = useWide();
  const undo = useUndo();
  const [stack, setStack] = useState(() => initial(section, wide));
  const [leaving, setLeaving] = useState<Entry | null>(null);
  // Only a pushed page slides in; the first pages and sidebar switches appear in place.
  const [entered, setEntered] = useState(-1);
  const [drag, setDrag] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const dragStart = useRef<{ x: number; t: number } | null>(null);

  // Crossing the breakpoint rebuilds the base: the section list exists only on narrow screens.
  useEffect(() => {
    setStack((s) => {
      const hasRoot = s[0]?.route.kind === "root";
      if (wide && hasRoot)
        return s.length > 1 ? s.slice(1) : [sectionEntry("general")];
      if (!wide && !hasRoot) return [rootEntry(), ...s];
      return s;
    });
  }, [wide]);

  // The open section outlives the dialog, so settings reopen where they were.
  const base = stack.find((e) => e.route.kind === "section")?.route;
  const open = base?.kind === "section" ? base.id : null;
  useEffect(() => setSection(open), [open, setSection]);

  // A leaving page normally ends with its transition; this covers a missed transitionend.
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(null), 400);
    return () => clearTimeout(timer);
  }, [leaving]);

  function pop() {
    const last = stack.at(-1);
    if (stack.length < 2 || !last) return;
    setLeaving(last);
    setStack(stack.slice(0, -1));
  }
  useEffect(() => {
    back.current = () => {
      if (stack.length < 2) return false;
      pop();
      return true;
    };
  });
  const nav: SettingsNav = {
    push(route, title) {
      const next = entry(route, title);
      setLeaving(null);
      setEntered(next.uid);
      setStack((s) => [...s, next]);
    },
    pop,
    replace(route) {
      setStack((s) =>
        s.map((e, i) => (i === s.length - 1 ? { ...e, route } : e)),
      );
    },
    defer: undo.defer,
    hidden: undo.hidden,
  };
  function openSection(id: SettingsSection) {
    if (!wide) return nav.push({ kind: "section", id }, labelOf(id));
    setLeaving(null);
    setStack([sectionEntry(id)]);
  }

  // A swipe from the leading edge goes back, like a native stack.
  function onPointerDown(event: PointerEvent) {
    if (stack.length < 2 || event.pointerType === "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientX - rect.left > 24) return;
    dragStart.current = { x: event.clientX, t: performance.now() };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: PointerEvent) {
    if (dragStart.current)
      setDrag(Math.max(0, event.clientX - dragStart.current.x));
  }
  function onPointerUp(event: PointerEvent) {
    const start = dragStart.current;
    if (!start) return;
    dragStart.current = null;
    const dx = event.clientX - start.x;
    const velocity = dx / (performance.now() - start.t);
    setDrag(0);
    if (
      dx > event.currentTarget.getBoundingClientRect().width * 0.35 ||
      velocity > 0.5
    )
      pop();
  }

  const top = stack.at(-1);
  const below = stack.at(-2);
  const pages = leaving ? [...stack, leaving] : stack;
  return (
    <SettingsNavContext value={nav}>
      {wide && (
        <aside className="flex w-56 shrink-0 flex-col gap-3 overflow-y-auto border-r bg-sidebar p-3">
          <p className="px-2.5 pt-3 pb-1 text-base font-semibold">Settings</p>
          <SidebarNav projects={projects} active={open} onOpen={openSection} />
        </aside>
      )}
      <div
        className="relative min-w-0 flex-1 overflow-hidden"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {pages.map((e, i) => {
          const isLeaving = e === leaving;
          const isTop = e === top;
          const isBelow = e === below;
          const isRoot = e.route.kind === "root";
          const previous = i > 0 ? pages[i - 1] : undefined;
          // The root's large title is its heading; the small one only appears on scroll.
          const TitleTag = isRoot ? "span" : "h2";
          return (
            <div
              key={e.uid}
              data-state={
                isLeaving
                  ? "leave"
                  : isTop
                    ? e.uid === entered
                      ? "enter"
                      : "top"
                    : "behind"
              }
              data-dragging={drag && (isTop || isBelow) ? "" : undefined}
              aria-hidden={!isTop || undefined}
              inert={!isTop || undefined}
              onTransitionEnd={(event) => {
                if (isLeaving && event.target === event.currentTarget)
                  setLeaving(null);
              }}
              className="settings-page absolute inset-0 flex flex-col bg-muted dark:bg-background"
              style={
                drag && isTop
                  ? { transform: `translateX(${drag}px)` }
                  : drag && isBelow
                    ? {
                        transform: `translateX(calc(-28% + ${drag * 0.28}px))`,
                        opacity: 0.6 + Math.min(drag / 600, 0.4),
                      }
                    : undefined
              }
            >
              <header
                className={cn(
                  "safe-top shrink-0 border-b border-transparent transition-colors duration-150 ease-out",
                  isRoot && scrolled && "border-border",
                )}
              >
                <div className="relative flex h-12 items-center px-2">
                  {previous && (
                    <button
                      type="button"
                      onClick={pop}
                      className="flex h-10 max-w-[40%] min-w-0 items-center gap-0.5 rounded-xl pr-2 text-[15px] text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/40 active:opacity-60 dark:text-chart-2"
                    >
                      <ChevronLeft
                        aria-hidden="true"
                        className="size-6 shrink-0"
                      />
                      <span className="truncate">{previous.title}</span>
                    </button>
                  )}
                  <TitleTag
                    aria-hidden={isRoot || undefined}
                    className={cn(
                      "pointer-events-none absolute inset-x-0 mx-auto w-fit max-w-[45%] truncate text-center text-[15px] font-semibold transition-opacity duration-150 ease-out",
                      isRoot && !scrolled && "opacity-0",
                    )}
                  >
                    {e.title}
                  </TitleTag>
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="ml-auto rounded-full"
                    aria-label="Close settings"
                    onClick={close}
                  >
                    <X />
                  </Button>
                </div>
              </header>
              <div
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
                onScroll={
                  isRoot
                    ? (event) => setScrolled(event.currentTarget.scrollTop > 40)
                    : undefined
                }
              >
                <div className="safe-bottom flex flex-col gap-5 px-4 pt-1 pb-8 md:px-5 md:pb-6">
                  {isRoot && (
                    <h2 className="-mb-1 px-1 text-3xl font-bold tracking-tight">
                      Settings
                    </h2>
                  )}
                  <Page
                    route={e.route}
                    projects={projects}
                    onAddProject={onAddProject}
                    onOpen={openSection}
                  />
                </div>
              </div>
            </div>
          );
        })}
        {undo.pending ? (
          <div
            key={undo.pending.id}
            role="status"
            className="settings-toast absolute inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-foreground py-2 pr-2 pl-4 text-sm text-background shadow-lg"
          >
            <span className="min-w-0 flex-1 truncate">{undo.pending.text}</span>
            <Button
              variant="ghost"
              className="text-chart-1 hover:bg-background/10 hover:text-chart-1 dark:text-chart-4 dark:hover:text-chart-4"
              onClick={undo.undo}
            >
              Undo
            </Button>
          </div>
        ) : (
          undo.error && (
            <div
              role="alert"
              className="settings-toast absolute inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-destructive py-2 pr-2 pl-4 text-sm text-white shadow-lg"
            >
              <span className="min-w-0 flex-1">{undo.error}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Dismiss"
                className="text-white hover:bg-white/15 hover:text-white"
                onClick={undo.dismissError}
              >
                <X />
              </Button>
            </div>
          )
        )}
      </div>
    </SettingsNavContext>
  );
}

function Page({
  route,
  projects,
  onAddProject,
  onOpen,
}: {
  route: SettingsRoute;
  projects: ProjectsData;
  onAddProject: () => void;
  onOpen: (id: SettingsSection) => void;
}) {
  switch (route.kind) {
    case "root":
      return <SectionList projects={projects} onOpen={onOpen} />;
    case "section":
      return route.id === "general" ? (
        <GeneralSettings />
      ) : route.id === "providers" ? (
        <ProviderSettings />
      ) : route.id === "projects" ? (
        <ProjectSettings projects={projects} onAddProject={onAddProject} />
      ) : (
        <DevicesSettings />
      );
    case "provider":
      return <ProviderPage id={route.id} />;
    case "sign-in":
      return (
        <ProviderSignIn providerId={route.provider} loginId={route.loginId} />
      );
    case "device":
      return <DevicePage id={route.id} />;
    case "add-device":
      return <AddDevicePage />;
  }
}

/** The phone's first page: every section with a one-line summary of what's in it. */
function SectionList({
  projects,
  onOpen,
}: {
  projects: ProjectsData;
  onOpen: (id: SettingsSection) => void;
}) {
  const { settings, models, providers } = useProviders();
  const { ref } = useContract(Devices, {});
  const devices = useWatch(ref?.devices);
  const model = findModel(models, settings?.defaultModel);
  const level = model
    ? clampThinking(model.thinkingLevels, settings?.defaultThinking ?? "medium")
    : null;
  const connected = providers?.filter((p) => p.stored).length;
  const missing = projects.projects.filter((p) => p.missing).length;
  const count = projects.projects.length;
  const summary: Record<SettingsSection, string | undefined> = {
    general: settings
      ? model
        ? `${model.name}${level && level !== "off" ? ` · ${level[0]?.toUpperCase()}${level.slice(1)}` : ""}`
        : "Choose a model for each conversation"
      : undefined,
    providers:
      connected === undefined
        ? undefined
        : connected
          ? `${connected} connected`
          : "None connected",
    projects: projects.projectsLoading
      ? undefined
      : `${count} ${count === 1 ? "project" : "projects"}${missing ? ` · ${missing} missing` : ""}`,
    devices: devices ? `${devices.length} signed in` : undefined,
  };
  return (
    <SettingsGroup>
      {sections.map(({ id, label, Icon }) => (
        <SettingsRow
          key={id}
          icon={
            <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-foreground">
              <Icon aria-hidden="true" className="size-4" />
            </span>
          }
          label={label}
          detail={summary[id]}
          onClick={() => onOpen(id)}
        />
      ))}
    </SettingsGroup>
  );
}

/** The wide-screen section list: compact, with the open section marked. */
function SidebarNav({
  projects,
  active,
  onOpen,
}: {
  projects: ProjectsData;
  active: SettingsSection | null;
  onOpen: (id: SettingsSection) => void;
}) {
  const missing = projects.projects.some((p) => p.missing);
  return (
    <nav aria-label="Settings sections" className="flex flex-col gap-0.5">
      {sections.map(({ id, label, Icon }) => {
        const on = id === active;
        return (
          <button
            key={id}
            type="button"
            aria-current={on ? "page" : undefined}
            onClick={() => onOpen(id)}
            className={cn(
              "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none transition-colors duration-100 ease-out focus-visible:ring-3 focus-visible:ring-ring/40",
              on
                ? "bg-background font-medium text-foreground shadow-xs ring-1 ring-border/70 dark:bg-accent dark:ring-0"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon
              aria-hidden="true"
              className={cn("size-4", on && "text-primary dark:text-chart-2")}
            />
            <span className="flex-1 text-left">{label}</span>
            {id === "projects" && missing && (
              <span
                role="img"
                aria-label="A project folder is missing"
                className="size-1.5 rounded-full bg-destructive"
              />
            )}
          </button>
        );
      })}
    </nav>
  );
}
