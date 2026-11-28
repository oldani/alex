import { File, Folder, Sparkles, SquareSlash, Terminal } from "@lucide/solid";
import type { FileSuggestion } from "@plugins/projects/contract";
import { For, Match, Show, Switch } from "solid-js";
import {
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
  | { value: string; label: string; file: FileSuggestion; after?: "continue" };

/**
 * `/` at the start of the message lists commands, templates and skills; `@` lists the folder's files. Choosing one
 * writes it into the text, as pi does: the message stays plain text.
 */
export function CompletionMenu(props: {
  completions: Completions;
  editor: TextEditorAdapter;
}) {
  // What each listed value stands for: the list hands back values and labels only.
  const rows = new Map<string, Row>();
  const listed = (list: Row[]) => {
    for (const row of list) rows.set(row.value, row);
    return list.map((row) => ({
      value: row.value,
      label: row.label,
      ...("after" in row && row.after ? { after: row.after } : {}),
    }));
  };
  const triggers = (): TriggerDefinition<string>[] => [
    {
      char: "/",
      boundary: "start" as const,
      spaces: false,
      items: (query: string) =>
        Promise.resolve(
          listed(
            props.completions.slash(query).map((slash) => ({
              value: `/${slash.name}`,
              label: slash.name,
              slash,
            })),
          ),
        ),
      insert: (item) => `/${item.label} `,
    },
    {
      char: "@",
      boundary: "word" as const,
      // A path: anything but whitespace and quotes, so folders and dots keep the match going.
      pattern: /[^\s"']/u,
      maxLength: 400,
      items: async (query: string, options: { signal: AbortSignal }) =>
        listed(
          (await props.completions.files(query, options.signal)).map(
            (file): Row => ({
              value: `@${file.path}`,
              label: file.path,
              file,
              ...(file.kind === "directory"
                ? { after: "continue" as const }
                : {}),
            }),
          ),
        ),
      insert: (item) => {
        const row = rows.get(item.value);
        return row && "file" in row
          ? fileReference(row.file)
          : `@${item.label} `;
      },
    },
  ];
  return (
    <TriggerMenu editor={props.editor} triggers={triggers()}>
      <TriggerMenuContent side="top" align="start">
        <TriggerMenuStatus class="sr-only" />
        <TriggerMenuEmpty>
          {(state) =>
            state.loading
              ? "Searching…"
              : state.empty
                ? "Nothing matches."
                : null
          }
        </TriggerMenuEmpty>
        <TriggerMenuList>
          {(state) => (
            <For
              each={(state.items as { value: string }[]).flatMap((item) => {
                const row = rows.get(item.value);
                return row ? [row] : [];
              })}
              keyed={(row) => row.value}
            >
              {(row) => (
                <TriggerMenuItem value={row().value} label={row().label}>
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
                          <span class="flex min-w-0 flex-1 flex-col">
                            <span class="truncate font-mono text-xs text-foreground">
                              /{slash().name}
                              <Show when={slash().argumentHint}>
                                <span class="text-muted-foreground">
                                  {" "}
                                  {slash().argumentHint}
                                </span>
                              </Show>
                            </span>
                            <Show when={slash().description}>
                              <span class="truncate text-xs text-muted-foreground">
                                {slash().description}
                              </span>
                            </Show>
                          </span>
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
                            <bdi>{file().path}</bdi>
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
