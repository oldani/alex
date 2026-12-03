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
  let opener: HTMLElement | null = null;
  let added = false;
  return (
    <Dialog
      open={state.dialogs.current() === "add-project"}
      instant={state.dialogs.instant()}
      onOpenChange={(open) => {
        if (open) return;
        state.dialogs.close();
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
          onAdded={() => {
            added = true;
            state.dialogs.close();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function Browser(props: { onAdded: () => void }) {
  const state = useContext(AppStateContext);
  const { data } = state;
  /** The folder shown, as the backend reads it (`~` or absolute) and as the breadcrumb writes it. */
  const [folder, setFolder] = createSignal({ path: "~", display: "~" });
  const [filter, setFilter] = createSignal("");
  const command = createCommandController();
  const [error, setError] = createSignal<{
    message: string;
    projectId?: string;
  }>();
  const listing = createMemo(() => {
    const abort = new AbortController();
    onCleanup(() => abort.abort());
    return data.projects.directories(folder().path, abort.signal);
  });
  const shown = createMemo(() => visibleEntries(listing().entries, filter()));
  const go = (path: string, home: string, rest = "") => {
    const display = folderInput(path, home).replace(/\/$/, "") || "/";
    setFolder({ path: display === "~" ? "~" : path, display });
    setFilter(rest);
    setError(undefined);
  };
  const enter = (name: string) => {
    const at = listing();
    go(`${at.path}/${name}`, at.home);
  };
  const up = () => {
    if (folder().path === "~") return;
    const at = listing();
    if (at.parent) go(at.parent, at.home);
  };
  /** Typing or pasting a `/` moves to that folder: relative to the one shown, or from `~` or `/`. */
  const type = (value: string) => {
    setError(undefined);
    if (!value.includes("/")) return setFilter(value);
    const at = listing();
    const target = /^[~/]/.test(value)
      ? value
      : `${folderInput(at.path, at.home)}${value}`;
    const { dir, query } = splitPath(target);
    const absolute = dir.startsWith("~") ? at.home + dir.slice(1) : dir;
    go(absolute, at.home, query);
  };
  const add = async (shownOnly: boolean) => {
    const at = listing();
    const match = shownOnly
      ? undefined
      : at.entries.find((entry) => entry.name === filter());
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

  return (
    <Command
      controller={command}
      query={filter()}
      onQueryChange={(value) => type(value)}
      onAction={(name) => enter(name)}
      filter={false}
      class="flex min-h-0 flex-1 flex-col"
    >
      <div class="flex items-center gap-1.5 border-b border-border p-2">
        <IconButton
          label="Go up one folder"
          size="sm"
          disabled={folder().path === "~"}
          onClick={() => up()}
        >
          <ArrowLeft />
        </IconButton>
        <div class="flex min-w-0 flex-1 items-center ps-1">
          <span class="max-w-1/2 min-w-0 shrink truncate-start font-mono text-base text-subtle-foreground md:text-sm">
            <bdi>{folder().display === "/" ? "/" : `${folder().display}/`}</bdi>
          </span>
          <CommandInput
            aria-label={`Find a folder in ${folder().display}`}
            autocomplete="off"
            spellcheck={false}
            autocapitalize="off"
            class="h-8 min-w-0 flex-1 ps-0 font-mono"
            onKeyDown={(event: KeyboardEvent) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void add(true);
              } else if (event.key === "Tab" && !event.shiftKey) {
                const name = command.getValue();
                if (!name) return;
                event.preventDefault();
                enter(name);
              } else if (event.key === "Backspace" && !filter()) {
                event.preventDefault();
                up();
              }
            }}
          />
        </div>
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
