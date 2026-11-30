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

type Entry<V> = {
  view: V;
  scroll: number;
  restore: () => boolean;
};

export type ViewStackController<V> = {
  top(): V | undefined;
  depth(): number;
  /**
   * Opens `view` over the list, saving its scroll position and where focus was. `opener` says what to focus on Back
   * instead: a selector inside the stack (the list renders again), or a function.
   */
  open(view: V, opener?: string | (() => void)): void;
  /** Back one view, restoring the list's scroll position and the opener's focus. */
  back(): void;
  clear(): void;
};

/**
 * `initial`: a view to show over the list, followed as it changes (a new one replaces the stack); Back focuses its
 * `opener` in the list.
 */
export function createViewStack<V>(
  initial?: () => { view: V; opener: string } | undefined,
): ViewStackController<V> & {
  attach(element: HTMLElement): void;
  settled(): void;
} {
  let container: HTMLElement | undefined;
  let pending: Entry<V> | undefined;
  const scroller = () =>
    container?.querySelector<HTMLElement>("[data-view-scroll]") ?? undefined;
  /** Returns whether it found what to focus: the list may still be loading its rows. */
  const focuser = (
    opener: string | (() => void) | undefined,
  ): (() => boolean) => {
    if (typeof opener === "function")
      return () => {
        opener();
        return true;
      };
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
  const [entries, setEntries] = createSignal<readonly Entry<V>[]>(() => {
    const start = initial?.();
    return start
      ? [{ view: start.view, scroll: 0, restore: focuser(start.opener) }]
      : [];
  });
  return {
    top: () => entries().at(-1)?.view,
    depth: () => entries().length,
    open(view, opener) {
      const entry = {
        view,
        scroll: scroller()?.scrollTop ?? 0,
        restore: focuser(opener),
      };
      setEntries((list) => [...list, entry]);
    },
    back() {
      const list = entries();
      pending = list.at(-1);
      setEntries(list.slice(0, -1));
    },
    clear() {
      pending = undefined;
      setEntries([]);
    },
    attach(element) {
      container = element;
    },
    settled() {
      const entry = pending;
      pending = undefined;
      if (!entry) return;
      // The list renders again and may load its rows first: try for a moment.
      let tries = 0;
      const attempt = () => {
        const scroll = scroller();
        if (scroll) scroll.scrollTop = entry.scroll;
        if (entry.restore() || ++tries > 40 || entries().length > 0) return;
        setTimeout(attempt, 25);
      };
      attempt();
    },
  };
}

type Stack<V> = ReturnType<typeof createViewStack<V>>;

const ViewStackContext = createContext<{
  back(): void;
  onClose?: (() => void) | undefined;
  closeLabel: string;
}>();

function Restore(props: { stack: Stack<never>; children: JSX.Element }) {
  onSettled(() => props.stack.settled());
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
