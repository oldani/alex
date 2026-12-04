import { ArrowLeft, X } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import {
  createContext,
  createEffect,
  createSignal,
  For,
  onSettled,
  useContext,
  Show,
} from "solid-js";
import { IconButton } from "./icon-button";

/** What going back to the view below focuses. */
type Return = {
  /** The view it belongs to, as JSON: views set from outside may have replaced it. */
  key: string;
  restore: () => void;
};

export type ViewStackController<V> = {
  top(): V | undefined;
  depth(): number;
  /**
   * Opens `view` over the list, saving where focus was. `opener` says what to focus on Back instead: a selector
   * inside the stack, or a function.
   */
  open(view: V, opener?: string | (() => void)): void;
  /** Back one view, focusing its opener. */
  back(): void;
  clear(): void;
  /** Only `view` over the list, whatever was stacked: Back from it focuses `opener`. */
  resetTo(view: V, opener?: string | (() => void)): void;
};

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
  /** Every view, bottom first. */
  views(): readonly V[];
  attach(element: HTMLElement): void;
  settled(): void;
} {
  let container: HTMLElement | undefined;
  let pending: (() => void) | undefined;
  /** By depth: what Back from the view above restores. */
  const returns: Return[] = [];
  const focuser = (opener: string | (() => void) | undefined): (() => void) => {
    if (typeof opener === "function") return opener;
    const active = document.activeElement;
    return () => {
      const target =
        opener !== undefined
          ? container?.querySelector<HTMLElement>(opener)
          : active instanceof HTMLElement
            ? active
            : undefined;
      if (target?.isConnected) target.focus();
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
    views,
    open(view, opener) {
      pending = undefined;
      const list = views();
      returns[list.length] = {
        key: JSON.stringify(view),
        restore: focuser(opener),
      };
      set([...list, view]);
    },
    back() {
      const list = views();
      const view = list.at(-1);
      if (view === undefined) return;
      const saved = returns[list.length - 1];
      const opener = options.opener?.(view);
      pending =
        saved && saved.key === JSON.stringify(view)
          ? saved.restore
          : opener !== undefined
            ? focuser(opener)
            : undefined;
      returns.length = list.length - 1;
      set(list.slice(0, -1));
    },
    clear() {
      pending = undefined;
      returns.length = 0;
      set([]);
    },
    resetTo(view, opener) {
      pending = undefined;
      returns.length = 0;
      returns[0] = { key: JSON.stringify(view), restore: focuser(opener) };
      set([view]);
    },
    attach(element) {
      container = element;
    },
    settled() {
      const restore = pending;
      pending = undefined;
      // Closing the view dropped focus to the page; never take it from what the owner focused since.
      const active = document.activeElement;
      if (restore && (!active || active === document.body)) restore();
    },
  };
}

type Stack<V> = ReturnType<typeof createViewStack<V>>;

const ViewStackContext = createContext<{
  back(): void;
  onClose?: (() => void) | undefined;
  closeLabel: string;
}>();

/**
 * One level of the stack. Levels below the top stay mounted, hidden but laid out, so going Back keeps their scroll
 * positions, open folders and search text. Adapted from apps/web's files panel.
 */
function Layer(props: { active: boolean; children: JSX.Element }) {
  return (
    <div
      class={[
        "col-start-1 row-start-1 flex min-h-0 min-w-0 flex-col",
        !props.active && "invisible",
      ]}
      inert={!props.active}
    >
      {props.children}
    </div>
  );
}

/**
 * Stacked views with Back, for the side panel and Settings: the list (`root`) with each open view over it. Nothing
 * animates. Esc inside goes back one view; going back shows the view below as it was left and focuses its opener.
 */
export function ViewStack<V>(props: {
  stack: Stack<V>;
  root: JSX.Element;
  children: (view: V) => JSX.Element;
  onClose?: () => void;
  closeLabel?: string;
  class?: string;
}) {
  // By depth and view: the same view can be open twice, such as a file, its diff, then the file again.
  const levels = () =>
    props.stack
      .views()
      .map((view, depth) => ({ id: `${depth}:${JSON.stringify(view)}`, view }));
  createEffect(
    () => props.stack.depth(),
    () => props.stack.settled(),
  );
  return (
    <div
      ref={(element) => props.stack.attach(element)}
      class={[
        "grid min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)]",
        props.class,
      ]}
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
        <Layer active={props.stack.depth() === 0}>{props.root}</Layer>
        <For each={levels()} keyed={(level) => level.id}>
          {(level, index) => (
            <Layer active={index() === props.stack.depth() - 1}>
              {props.children(level().view)}
            </Layer>
          )}
        </For>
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
