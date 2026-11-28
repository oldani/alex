import { Folder, MessageSquare } from "@lucide/solid";
import { useNavigate } from "@solidjs/router";
import { formatShortcut } from "@ui-sdk/solid/shortcuts";
import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  Show,
  useContext,
} from "solid-js";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { AppStateContext, projectName } from "@/state/app-state";
import type { AppCommand } from "@/state/commands";

const CONVERSATION = "conversation:";
const PROJECT = "project:";
const ACTION = "action:";
const DEBOUNCE_MS = 150;

/** The server matched these already; the rest match on their label and keywords. */
function filter(
  item: { value: string; label?: string; keywords?: readonly string[] },
  query: string,
) {
  if (item.value.startsWith(CONVERSATION)) return true;
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [item.label ?? "", ...(item.keywords ?? [])].some((text) =>
    text.toLowerCase().includes(needle),
  );
}

/** ⌘K: the app's commands, conversations by title or project (recent ones first), and projects. */
export function CommandPalette(props: { commands: readonly AppCommand[] }) {
  const state = useContext(AppStateContext);
  const open = () => state.dialogs.current() === "palette";
  return (
    <Dialog
      open={open()}
      instant={state.dialogs.instant()}
      onOpenChange={(value) => {
        if (!value) state.dialogs.close();
      }}
    >
      <DialogContent
        initialFocus="[data-slot=command-input]"
        class="fixed inset-x-0 top-24 mx-auto flex max-h-3/4 w-full max-w-lg flex-col rounded-3xl max-md:inset-x-2 max-md:top-2 max-md:w-auto max-md:max-w-none"
      >
        <DialogTitle class="sr-only">Command palette</DialogTitle>
        <DialogDescription class="sr-only">
          Run a command, open a conversation, or switch project.
        </DialogDescription>
        <Show when={open()}>
          <Palette commands={props.commands} />
        </Show>
      </DialogContent>
    </Dialog>
  );
}

function Palette(props: { commands: readonly AppCommand[] }) {
  const state = useContext(AppStateContext);
  const navigate = useNavigate();
  const [query, setQuery] = createSignal("");
  const [debounced, setDebounced] = createSignal("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const type = (value: string) => {
    setQuery(value);
    clearTimeout(timer);
    timer = setTimeout(() => setDebounced(value.trim()), DEBOUNCE_MS);
  };
  const results = createMemo(() =>
    state.data.search.conversations(debounced()),
  );
  const actions = () =>
    props.commands.filter((command) => command.palette && command.enabled());
  const run = (value: string) => {
    state.dialogs.close();
    if (value.startsWith(ACTION))
      props.commands.find((c) => c.id === value.slice(ACTION.length))?.run();
    else if (value.startsWith(CONVERSATION))
      navigate(`/c/${value.slice(CONVERSATION.length)}`);
    else if (value.startsWith(PROJECT)) {
      state.newConversation();
      state.selectProject(value.slice(PROJECT.length));
    }
  };
  return (
    <Command
      query={query()}
      onQueryChange={type}
      filter={filter}
      onAction={run}
      class="flex min-h-0 flex-1 flex-col"
    >
      <div class="border-b border-border p-1">
        <CommandInput
          aria-label="Search commands, conversations and projects"
          placeholder="Search commands, conversations and projects"
          maxlength={500}
        />
      </div>
      <CommandEmpty>Nothing matches.</CommandEmpty>
      <CommandList class="max-h-96 min-h-0 flex-1">
        <CommandGroup>
          <CommandGroupLabel>Actions</CommandGroupLabel>
          <For each={actions()} keyed={(command) => command.id}>
            {(command) => (
              <CommandItem
                value={`${ACTION}${command().id}`}
                label={command().label}
              >
                <span class="min-w-0 flex-1 truncate">{command().label}</span>
                <Show when={command().keys}>
                  {(keys) => <Kbd decorative>{formatShortcut(keys())}</Kbd>}
                </Show>
              </CommandItem>
            )}
          </For>
        </CommandGroup>
        <Errored
          fallback={() => (
            <p role="alert" class="px-3 py-2 text-xs text-muted-foreground">
              Couldn't search conversations. Change the search to try again.
            </p>
          )}
        >
          <Loading
            fallback={
              <p role="status" class="px-3 py-2 text-xs text-muted-foreground">
                Searching conversations…
              </p>
            }
          >
            <Show when={results().conversations.length}>
              <CommandGroup>
                <CommandGroupLabel>
                  {debounced() ? "Conversations" : "Recent conversations"}
                </CommandGroupLabel>
                <For
                  each={results().conversations}
                  keyed={(conversation) => conversation.id}
                >
                  {(conversation) => (
                    <CommandItem
                      value={`${CONVERSATION}${conversation().id}`}
                      label={conversation().title}
                    >
                      <MessageSquare class="shrink-0 text-muted-foreground" />
                      <span class="min-w-0 flex-1 truncate">
                        {conversation().title}
                      </span>
                      <span class="shrink-0 font-mono text-xs text-muted-foreground">
                        {projectName(
                          conversation().projectId,
                          state.data.projects.projects(),
                        )}
                      </span>
                    </CommandItem>
                  )}
                </For>
              </CommandGroup>
            </Show>
          </Loading>
        </Errored>
        <Show when={state.data.projects.projects()?.length}>
          <CommandGroup>
            <CommandGroupLabel>Projects</CommandGroupLabel>
            <For
              each={state.data.projects.projects()}
              keyed={(project) => project.id}
            >
              {(project) => (
                <CommandItem
                  value={`${PROJECT}${project().id}`}
                  label={`New conversation in ${project().name}`}
                  keywords={[project().name, project().displayPath]}
                  disabled={project().missing}
                >
                  <Folder class="shrink-0 text-muted-foreground" />
                  <span class="min-w-0 flex-1 truncate">
                    New conversation in {project().name}
                  </span>
                  <span class="shrink-0 truncate-start font-mono text-xs text-muted-foreground">
                    <bdi>
                      {project().missing
                        ? "Folder not found"
                        : project().displayPath}
                    </bdi>
                  </span>
                </CommandItem>
              )}
            </For>
          </CommandGroup>
        </Show>
      </CommandList>
    </Command>
  );
}
