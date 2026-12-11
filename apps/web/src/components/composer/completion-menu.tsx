import { File, Folder, Sparkles, SquareSlash, Terminal } from "@lucide/solid";
import type { FileSuggestion } from "@alex/app/v1";
import {
  createMemo,
  createSignal,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
} from "solid-js";
import {
  createTriggerMenuController,
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
  type TextEditorAdapter,
  type TriggerDefinition,
} from "@/components/ui/trigger-menu";
import {
  fileReference,
  type Completions,
  type SlashItem,
} from "@/state/completions";

type Row =
  | { value: string; label: string; slash: SlashItem }
  | { value: string; label: string; file: FileSuggestion };

/** Wait this long after typing before asking for files, so each keystroke doesn't cost a request. */
const DEBOUNCE_MS = 60;
/** While the folder's walk runs, ask again this often: each answer finds more. */
const AGAIN_MS = 250;

/**
 * `/` at the start of the message lists commands, templates and skills; `@` lists the folder's files. Choosing one
 * writes it into the text, as pi does: the message stays plain text. Choosing a folder lists what's inside it.
 *
 * Files come from outside the menu, rendered as its items, rather than from a trigger's loader:
 * the loader waits 150 ms and empties the list whenever the level changes. Here earlier files stay listed while a
 * newer search runs, a query searched before shows its last results at once, and entering a folder keeps the
 * menu open instead of closing and reopening it. The menu's `status` option isn't passed: its parts read it only
 * when the menu's own state changes, so a search that ends without changing the list would stay "Searching…".
 */
export function CompletionMenu(props: {
  completions: Completions;
  anchor: HTMLElement;
  editor: TextEditorAdapter;
  /** Runs a chosen `command`, like `/tree`, instead of writing it; `false` writes it as text. `match`: its range. */
  onCommand?: (
    item: SlashItem,
    match: { start: number; end: number },
  ) => boolean;
}) {
  const menu = createTriggerMenuController();
  // The open match. It stays after the menu closes, so the list doesn't empty while it animates out.
  const [match, setMatch] = createSignal<{ trigger: string; query: string }>();
  const [files, setFiles] = createSignal<{
    for?: string;
    items: FileSuggestion[];
  }>({ items: [] });
  // The last results for each query: shown at once when it comes back, while a fresh search runs.
  const seen = new Map<string, FileSuggestion[]>();
  // The folder just chosen, until the menu has reopened on it.
  let entering = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let asking: { query: string; controller: AbortController } | undefined;
  const stopAsking = () => {
    clearTimeout(timer);
    asking?.controller.abort();
    asking = undefined;
  };
  onCleanup(stopAsking);
  const search = (query: string, wait = DEBOUNCE_MS) => {
    if (asking?.query === query) return;
    stopAsking();
    const known = seen.get(query);
    if (known) setFiles({ for: query, items: known });
    const controller = new AbortController();
    asking = { query, controller };
    const ask = () =>
      props.completions
        .files(query, controller.signal)
        .then(done, () => done({ items: [], complete: true }));
    const done = (found: { items: FileSuggestion[]; complete: boolean }) => {
      if (controller.signal.aborted) return;
      seen.set(query, found.items);
      setFiles({ for: query, items: found.items });
      if (found.complete) asking = undefined;
      else timer = setTimeout(ask, AGAIN_MS);
    };
    timer = setTimeout(ask, wait);
  };
  const follow = () => {
    const at = menu.getMatch();
    if (!at) return;
    setMatch({ trigger: at.trigger, query: at.query });
    if (at.trigger === "@") search(at.query);
  };
  const searching = () => {
    const at = match();
    return at?.trigger === "@" && files().for !== at.query;
  };
  const rows = createMemo((): Row[] => {
    const at = match();
    if (at?.trigger === "/")
      return props.completions.slash(at.query).map((slash) => ({
        value: `/${slash.name}`,
        label: slash.name,
        slash,
      }));
    if (at?.trigger === "@")
      return files().items.map((file) => ({
        value: `@${file.path}`,
        label: file.path,
        file,
      }));
    return [];
  });
  const triggers: TriggerDefinition<string>[] = [
    {
      char: "/",
      boundary: "start",
      spaces: false,
      filter: false,
      insert: (item) => `/${item.label} `,
    },
    {
      char: "@",
      boundary: "word",
      // A path: anything but whitespace and quotes, so folders and dots keep the match going.
      pattern: /[^\s"']/u,
      maxLength: 400,
      filter: false,
      insert: (item) => {
        const row = rows().find((each) => each.value === item.value);
        if (!row || !("file" in row)) return `@${item.label} `;
        const reference = fileReference(row.file);
        // A quoted folder can't be matched again, so it ends the menu like a file.
        if (row.file.kind === "directory" && !reference.includes('"')) {
          // The menu ends the match once this is written: keep it open, and match the folder in the next microtask.
          entering = true;
          search(reference.slice(1), 0);
          queueMicrotask(() => {
            entering = false;
            void menu.open({ trigger: "@" });
            if (!menu.getMatch()) menu.close();
          });
        }
        return reference;
      },
    },
  ];
  return (
    <TriggerMenu
      editor={props.editor}
      triggers={triggers}
      controller={menu}
      onQueryChange={follow}
      onSelect={(value: string, details) => {
        const row = rows().find((each) => each.value === value);
        if (
          row &&
          "slash" in row &&
          row.slash.kind === "command" &&
          props.onCommand?.(row.slash, details.match)
        )
          details.preventDefault();
      }}
      onOpenChange={(open: boolean, details: { cancel(): void }) => {
        if (open) follow();
        else if (entering) details.cancel();
        else stopAsking();
      }}
    >
      <TriggerMenuContent
        anchor={props.anchor}
        side="top"
        sideOffset={8}
        align="start"
        class="w-(--anchor-width)"
      >
        <TriggerMenuStatus class="sr-only" />
        <TriggerMenuEmpty>
          {(state) =>
            searching() && !rows().length
              ? "Searching…"
              : state.empty && !searching()
                ? "Nothing matches."
                : null
          }
        </TriggerMenuEmpty>
        <TriggerMenuList>
          {() => (
            <For each={rows()} keyed={(row) => row.value}>
              {(row) => (
                <TriggerMenuItem
                  value={row().value}
                  label={row().label}
                  class="pointer-coarse:min-h-9!"
                >
                  <Switch>
                    <Match
                      when={
                        "slash" in row() &&
                        (row() as { slash: SlashItem }).slash
                      }
                    >
                      {(slash) => (
                        <>
                          <Switch>
                            <Match when={slash().kind === "skill"}>
                              <Sparkles class="shrink-0 text-muted-foreground" />
                            </Match>
                            <Match when={slash().kind === "command"}>
                              <Terminal class="shrink-0 text-muted-foreground" />
                            </Match>
                            <Match when={true}>
                              <SquareSlash class="shrink-0 text-muted-foreground" />
                            </Match>
                          </Switch>
                          <span
                            class="max-w-3/5 shrink-0 truncate font-mono text-xs font-medium text-foreground"
                            title={`/${slash().name}`}
                          >
                            /{slash().name}
                          </span>
                          <Show when={slash().argumentHint}>
                            <span
                              class="max-w-1/3 shrink-0 truncate font-mono text-xs text-muted-foreground"
                              title={slash().argumentHint}
                            >
                              {slash().argumentHint}
                            </span>
                          </Show>
                          <Show when={slash().description}>
                            <span
                              class="min-w-0 truncate text-xs text-muted-foreground"
                              title={slash().description}
                            >
                              {slash().description}
                            </span>
                          </Show>
                        </>
                      )}
                    </Match>
                    <Match
                      when={
                        "file" in row() &&
                        (row() as { file: FileSuggestion }).file
                      }
                    >
                      {(file) => (
                        <>
                          <Show
                            when={file().kind === "directory"}
                            fallback={
                              <File class="shrink-0 text-muted-foreground" />
                            }
                          >
                            <Folder class="shrink-0 text-muted-foreground" />
                          </Show>
                          <span class="min-w-0 flex-1 truncate-start font-mono text-xs">
                            <bdi>
                              <MarkedPath
                                path={file().path}
                                marks={file().marks}
                              />
                            </bdi>
                          </span>
                        </>
                      )}
                    </Match>
                  </Switch>
                </TriggerMenuItem>
              )}
            </For>
          )}
        </TriggerMenuList>
      </TriggerMenuContent>
    </TriggerMenu>
  );
}

/** `path` with the characters the query matched in bold. */
function MarkedPath(props: {
  path: string;
  marks?: readonly number[] | undefined;
}) {
  const runs = createMemo(() => {
    const marked = new Set(props.marks);
    const out: { text: string; marked: boolean }[] = [];
    // Marks are UTF-16 offsets.
    for (let at = 0; at < props.path.length; at++) {
      const char = props.path[at] ?? "";
      const last = out.at(-1);
      if (last && last.marked === marked.has(at)) last.text += char;
      else out.push({ text: char, marked: marked.has(at) });
    }
    return out;
  });
  return (
    <For each={runs()}>
      {(run) => (
        <Show when={run.marked} fallback={run.text}>
          <mark class="bg-transparent font-semibold text-inherit">
            {run.text}
          </mark>
        </Show>
      )}
    </For>
  );
}
