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
  restore: () => void;
};

export type ViewStackController<V> = {
  top(): V | undefined;
  depth(): number;
  /** Opens `view` over the list, saving its scroll position and where focus was (or `opener`, to focus it back). */
  open(view: V, opener?: Element | (() => void)): void;
  /** Back one view, restoring the list's scroll position and the opener's focus. */
  back(): void;
  clear(): void;
};

export function createViewStack<V>(): ViewStackController<V> & {
  attach(element: HTMLElement): void;
  settled(): void;
} {
  const [entries, setEntries] = createSignal<readonly Entry<V>[]>([]);
  let container: HTMLElement | undefined;
  let pending: Entry<V> | undefined;
  const scroller = () =>
    container?.querySelector<HTMLElement>("[data-view-scroll]") ?? undefined;
  const focuser = (opener: Element | (() => void) | undefined) => {
    if (typeof opener === "function") return opener;
    const element =
      opener ?? (document.activeElement as HTMLElement | null) ?? undefined;
    const path = element instanceof HTMLElement ? element : undefined;
    const id = path?.id;
    return () => {
      const target =
        path?.isConnected === true
          ? path
          : id
            ? document.getElementById(id)
            : undefined;
      target?.focus();
    };
  };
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
      const scroll = scroller();
      if (scroll) scroll.scrollTop = entry.scroll;
      entry.restore();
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

/** One stacked view: Back, its title (truncated from the start), its actions and Close, then its body. */
export function ViewPage(props: {
  title: JSX.Element;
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
        <IconButton
          label="Back"
          size="sm"
          data-view-back=""
          onClick={() => stack.back()}
        >
          <ArrowLeft />
        </IconButton>
        <h2 class="min-w-0 flex-1 truncate-start px-1 font-mono text-xs font-medium text-foreground">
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
