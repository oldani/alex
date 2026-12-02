import { ArrowLeft, X } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import {
  createContext,
  createSignal,
  onSettled,
  Show,
  useContext,
} from "solid-js";
import { IconButton } from "./icon-button";

/** What going back to the view below restores: where its list was scrolled, and what had focus. */
type Return = {
  /** The view it belongs to, as JSON: views set from outside may have replaced it. */
  key: string;
  scroll: number;
  restore: () => boolean;
};

export type ViewStackController<V> = {
  top(): V | undefined;
  depth(): number;
  /**
   * Opens `view` over the list, saving its scroll position and where focus was. `opener` says what to focus on Back
   * instead: a selector inside the stack (the list renders again), or a function that returns `false` while the list
   * isn't ready.
   */
  open(view: V, opener?: Opener): void;
  /** Back one view, restoring the list's scroll position and the opener's focus. */
  back(): void;
  clear(): void;
  /** Only `view` over the list, whatever was stacked: Back from it focuses `opener`. */
  resetTo(view: V, opener?: Opener): void;
};

/** What to focus on Back: a selector inside the stack, or a function that returns `false` to be tried again. */
type Opener = string | (() => boolean | void);

/**
 * The views stacked over a list. By default the stack keeps them; with `views` its owner does, such as a store that
 * outlives the component or restores them after a reload. `opener` names what to focus on Back from a view this
 * stack didn't open itself (one set from outside), like its row in the list.
 */
export function createViewStack<V>(
  options: {
    views?: { get: () => readonly V[]; set: (views: readonly V[]) => void };
    opener?: (view: V) => string;
  } = {},
): ViewStackController<V> & {
  attach(element: HTMLElement): void;
  settled(): void;
  stopRestoring(): void;
} {
  let container: HTMLElement | undefined;
  let pending: Partial<Return> | undefined;
  /** Stops a Back's focus restoration that is still waiting for the list's rows. */
  let stopRestoring = () => {};
  /** By depth: what Back from the view above restores. */
  const returns: Return[] = [];
  const scroller = () =>
    container?.querySelector<HTMLElement>("[data-view-scroll]") ?? undefined;
  /** Returns whether it found what to focus: the list may still be loading its rows. */
  const focuser = (opener: Opener | undefined): (() => boolean) => {
    if (typeof opener === "function") return () => opener() !== false;
    const active = document.activeElement;
    return () => {
      const target =
        opener !== undefined
          ? container?.querySelector<HTMLElement>(opener)
          : active instanceof HTMLElement && active.isConnected
            ? active
            : undefined;
      target?.focus();
      return !!target;
    };
  };
  const [own, setOwn] = createSignal<readonly V[]>([]);
  const read = options.views?.get ?? own;
  const write = options.views?.set ?? ((next: readonly V[]) => setOwn(next));
  /**
   * The last views written, and what the source read when they were. Reads lag writes until the next flush, so two
   * operations in one handler (Back, then open) build on what was written, until the source shows something new.
   */
  let written: { over: string; views: readonly V[] } | undefined;
  const views = (): readonly V[] => {
    const now = read();
    return written && JSON.stringify(now) === written.over
      ? written.views
      : now;
  };
  const set = (next: readonly V[]) => {
    written = { over: JSON.stringify(read()), views: next };
    write(next);
  };
  return {
    top: () => views().at(-1),
    depth: () => views().length,
    open(view, opener) {
      stopRestoring();
      const list = views();
      returns[list.length] = {
        key: JSON.stringify(view),
        scroll: scroller()?.scrollTop ?? 0,
        restore: focuser(opener),
      };
      set([...list, view]);
    },
    back() {
      stopRestoring();
      const list = views();
      const view = list.at(-1);
      if (view === undefined) return;
      const saved = returns[list.length - 1];
      const opener = options.opener?.(view);
      pending =
        saved && saved.key === JSON.stringify(view)
          ? saved
          : opener !== undefined
            ? { restore: focuser(opener) }
            : undefined;
      returns.length = list.length - 1;
      set(list.slice(0, -1));
    },
    clear() {
      stopRestoring();
      pending = undefined;
      returns.length = 0;
      set([]);
    },
    resetTo(view, opener) {
      stopRestoring();
      pending = undefined;
      returns.length = 0;
      returns[0] = {
        key: JSON.stringify(view),
        scroll: scroller()?.scrollTop ?? 0,
        restore: focuser(opener),
      };
      set([view]);
    },
    attach(element) {
      container = element;
    },
    settled() {
      const entry = pending;
      pending = undefined;
      stopRestoring();
      if (!entry) return;
      // The list renders again and may load its rows first, so it tries for a moment, like `keepFocus`, but longer:
      // only while focus is on the page, and never after the owner focuses something or the stack changes.
      let tries = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stop = () => {
        clearTimeout(timer);
        document.removeEventListener("focusin", stop);
        stopRestoring = () => {};
      };
      const attempt = () => {
        const scroll = scroller();
        if (scroll && entry.scroll !== undefined)
          scroll.scrollTop = entry.scroll;
        const active = document.activeElement;
        if (active && active !== document.body) return stop();
        if (entry.restore?.() || ++tries > 40) return stop();
        timer = setTimeout(attempt, 25);
      };
      stopRestoring = stop;
      attempt();
      if (stopRestoring === stop) document.addEventListener("focusin", stop);
    },
    stopRestoring: () => stopRestoring(),
  };
}

type Stack<V> = ReturnType<typeof createViewStack<V>>;

const ViewStackContext = createContext<{
  back(): void;
  onClose?: (() => void) | undefined;
  closeLabel: string;
}>();

function Restore(props: { stack: Stack<never>; children: JSX.Element }) {
  onSettled(() => {
    props.stack.settled();
    return () => props.stack.stopRestoring();
  });
  return <>{props.children}</>;
}

/**
 * Stacked views with Back, for the side panel and Settings: the list (`root`) or the top view. Nothing animates. Esc
 * inside goes back one view; going back restores the list's scroll position (`data-view-scroll`) and the opener's focus.
 */
export function ViewStack<V>(props: {
  stack: Stack<V>;
  root: JSX.Element;
  children: (view: V) => JSX.Element;
  onClose?: () => void;
  closeLabel?: string;
  class?: string;
}) {
  return (
    <div
      ref={(element) => props.stack.attach(element)}
      class={["flex min-h-0 flex-col", props.class]}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || props.stack.depth() === 0) return;
        event.preventDefault();
        event.stopPropagation();
        props.stack.back();
      }}
    >
      <ViewStackContext
        value={{
          back: () => props.stack.back(),
          get onClose() {
            return props.onClose;
          },
          get closeLabel() {
            return props.closeLabel ?? "Close";
          },
        }}
      >
        <Show
          when={props.stack.top()}
          keyed
          fallback={
            <Restore stack={props.stack as Stack<never>}>{props.root}</Restore>
          }
        >
          {(view) => props.children(view)}
        </Show>
      </ViewStackContext>
    </div>
  );
}

/**
 * One stacked view: Back, its title (truncated from the start), its actions and Close, then its body. `back={false}`
 * drops Back, for a view shown on its own.
 */
export function ViewPage(props: {
  title: JSX.Element;
  back?: boolean;
  /** Machine values (paths, SHAs) use mono; names don't. */
  mono?: boolean;
  actions?: JSX.Element;
  children: JSX.Element;
  class?: string;
}) {
  const stack = useContext(ViewStackContext);
  let page: HTMLElement | undefined;
  onSettled(() => {
    page?.querySelector<HTMLElement>("[data-view-back]")?.focus();
  });
  return (
    <div
      ref={(element) => (page = element)}
      class={["flex min-h-0 flex-1 flex-col", props.class]}
    >
      <div class="flex h-12 shrink-0 items-center gap-1 border-b border-border px-2">
        <Show when={props.back !== false}>
          <IconButton
            label="Back"
            size="sm"
            data-view-back=""
            onClick={() => stack.back()}
          >
            <ArrowLeft />
          </IconButton>
        </Show>
        <h2
          class={[
            "min-w-0 flex-1 truncate-start px-1 font-medium text-foreground",
            props.mono === false ? "text-sm" : "font-mono text-xs",
          ]}
        >
          <bdi>{props.title}</bdi>
        </h2>
        <div class="flex shrink-0 items-center gap-0.5">{props.actions}</div>
        <Show when={stack.onClose}>
          {(close) => (
            <IconButton
              label={stack.closeLabel}
              size="sm"
              onClick={() => close()()}
            >
              <X />
            </IconButton>
          )}
        </Show>
      </div>
      {props.children}
    </div>
  );
}
