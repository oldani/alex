import { ArrowLeft, Folder } from "@lucide/solid";
import { PluginError } from "@earendil-works/chord";
import { compile } from "@alex/app/v1";
import { ProjectExistsDetails } from "@plugins/projects/contract";
import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  onCleanup,
  Show,
  useContext,
} from "solid-js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  createCommandController,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  createDialogController,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Kbd } from "@/components/ui/kbd";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { folderInput, splitPath, visibleEntries } from "./folder-path";

const existsDetails = compile(ProjectExistsDetails);

/** Add project: browse local folders from `~/` and add one. */
export function AddProjectDialog() {
  const state = useContext(AppStateContext);
  const dialog = createDialogController();
  let opener: HTMLElement | null = null;
  let added = false;
  return (
    <Dialog
      open={state.store.ui.dialog === "add-project"}
      controller={dialog}
      instant={state.store.ui.dialogInstant}
      onOpenChange={(open) => {
        if (open) return;
        state.closeDialog();
      }}
      onOpenChangeComplete={(open) => {
        if (open) return;
        const target = added
          ? document.getElementById("project-trigger")
          : opener;
        added = false;
        target?.focus();
      }}
    >
      <DialogContent
        finalFocus="none"
        initialFocus={"[data-slot=command-input]"}
        class="fixed inset-x-0 top-24 mx-auto flex max-h-3/4 w-full max-w-lg flex-col rounded-3xl max-md:inset-x-2 max-md:top-2 max-md:w-auto max-md:max-w-none"
        ref={() => {
          opener = document.activeElement as HTMLElement | null;
        }}
      >
        <DialogTitle class="sr-only">Add project</DialogTitle>
        <DialogDescription class="sr-only">
          Choose a local folder for your project.
        </DialogDescription>
        <Browser
          onEscape={(event) => dialog.close({ reason: "escape-key", event })}
          onAdded={() => {
            added = true;
            state.closeDialog();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function Browser(props: {
  onAdded: () => void;
  onEscape: (event: KeyboardEvent) => void;
}) {
  const state = useContext(AppStateContext);
  const { data } = state;
  const [input, setInput] = createSignal("~/");
  const command = createCommandController();
  const [error, setError] = createSignal<{
    message: string;
    projectId?: string;
  }>();
  const parts = createMemo(() => splitPath(input()));
  const listing = createMemo(() => {
    const abort = new AbortController();
    onCleanup(() => abort.abort());
    return data.projects.directories(parts().dir, abort.signal);
  });
  const shown = createMemo(() =>
    visibleEntries(listing().entries, parts().query),
  );
  const edit = (value: string) => {
    setInput(value);
    setError(undefined);
  };
  const enter = (name: string) => {
    const at = listing();
    edit(folderInput(`${at.path}/${name}`, at.home));
  };
  const up = () => {
    const at = listing();
    if (parts().query) return edit(folderInput(at.path, at.home));
    if (at.parent) edit(folderInput(at.parent, at.home));
  };
  const add = async (shownOnly: boolean) => {
    const at = listing();
    const match = shownOnly
      ? undefined
      : at.entries.find((entry) => entry.name === parts().query);
    const path = match?.path ?? at.path;
    try {
      const project = await data.projects.add(path);
      state.selectProject(project.id);
      state.toaster(
        `Added ${project.name}. Conversations can start there now.`,
        {
          duration: 3000,
        },
      );
      props.onAdded();
    } catch (failure) {
      if (
        failure instanceof PluginError &&
        failure.code === "project_exists" &&
        existsDetails.check(failure.details)
      ) {
        const id = failure.details.projectId;
        const existing = data.projects.projects()?.find((p) => p.id === id);
        setError({
          message: `${existing?.name ?? "This folder"} is already a project.`,
          projectId: id,
        });
        return;
      }
      setError({ message: errorText(failure) });
    }
  };
  const atHome = () => parts().dir === "~" && !parts().query;

  return (
    <Command
      controller={command}
      query={input()}
      onQueryChange={(value) => edit(value)}
      onAction={(name) => enter(name)}
      filter={false}
      class="flex min-h-0 flex-1 flex-col"
    >
      <div class="flex items-center gap-1.5 border-b border-border p-2">
        <IconButton
          label="Go up one folder"
          size="sm"
          disabled={atHome()}
          onClick={() => up()}
        >
          <ArrowLeft />
        </IconButton>
        <CommandInput
          aria-label="Folder path"
          autocomplete="off"
          spellcheck={false}
          autocapitalize="off"
          class="h-8 min-w-0 flex-1 px-1 font-mono"
          onKeyDown={(event: KeyboardEvent) => {
            const field = event.currentTarget as HTMLInputElement;
            if (event.key === "Escape") {
              // The path is never empty: Esc closes the dialog instead of clearing it.
              event.preventDefault();
              props.onEscape(event);
            } else if (
              event.key === "Enter" &&
              (event.metaKey || event.ctrlKey)
            ) {
              event.preventDefault();
              void add(true);
            } else if (event.key === "Tab" && !event.shiftKey) {
              const name = command.getValue();
              if (!name) return;
              event.preventDefault();
              enter(name);
            } else if (
              event.key === "Backspace" &&
              !parts().query &&
              field.selectionStart === field.value.length &&
              field.selectionEnd === field.value.length &&
              input() !== "~/"
            ) {
              event.preventDefault();
              up();
            }
          }}
        />
        <Button
          variant="primary"
          size="sm"
          iconSide="end"
          aria-keyshortcuts="Meta+Enter"
          onClick={() => add(false)}
        >
          Add
          <Kbd
            decorative
            class="bg-primary-foreground/15 text-primary-foreground max-md:hidden"
          >
            ⌘↵
          </Kbd>
        </Button>
      </div>
      <Errored
        fallback={(failure) => (
          <p class="px-4 py-6 text-center text-sm text-muted-foreground">
            {errorText(failure())}
          </p>
        )}
      >
        <Loading
          fallback={
            <p class="px-4 py-6 text-center text-sm text-muted-foreground">
              Loading…
            </p>
          }
        >
          <div class="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">
            Directories
          </div>
          <Show when={shown().length === 0}>
            <CommandEmpty>No directories found.</CommandEmpty>
          </Show>
          <CommandList class="max-h-80 min-h-0 flex-1">
            <For each={shown()} keyed={(entry) => entry.name}>
              {(entry) => (
                <CommandItem value={entry().name} label={entry().name}>
                  <Folder class="shrink-0 text-muted-foreground" />
                  <span class="min-w-0 flex-1 truncate">{entry().name}</span>
                  <Show when={entry().isGitRoot}>
                    <Badge>Git</Badge>
                  </Show>
                </CommandItem>
              )}
            </For>
          </CommandList>
          <Show when={listing().truncated}>
            <p class="px-3 py-2 text-xs text-muted-foreground">
              Showing the first entries.
            </p>
          </Show>
        </Loading>
      </Errored>
      <Show when={error()}>
        {(failure) => (
          <div
            role="alert"
            class="flex flex-wrap items-center gap-2 border-t border-border bg-removed-muted px-3 py-2.5 text-xs text-foreground"
          >
            <span class="flex-1">{failure().message}</span>
            <Show when={failure().projectId}>
              {(id) => (
                <Button
                  size="sm"
                  onClick={() => {
                    state.selectProject(id());
                    props.onAdded();
                  }}
                >
                  Select existing project
                </Button>
              )}
            </Show>
          </div>
        )}
      </Show>
    </Command>
  );
}
