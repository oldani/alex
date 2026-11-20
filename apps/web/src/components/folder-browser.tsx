import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Folder } from "lucide-react";
import type { DirectoryListing } from "../../../backend/plugins/projects/contract";
import { errorMessage } from "@/lib/api";
import { PluginError, compile } from "@alex/app/v1";
import { ProjectExistsDetails } from "../../../backend/plugins/projects/contract";
const existingDetails = compile(ProjectExistsDetails);
import { listDirectories } from "@/features/projects/commands";
import {
  browserInput,
  directoryInput,
  visibleDirectories,
} from "@/features/projects/browser";
import {
  CommandDialog,
  Command,
  CommandInput,
  CommandList,
  CommandGroup,
  CommandItem,
  CommandEmpty,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import {
  KeyHintFooter,
  isModEvent,
  modKey,
} from "@/features/shortcuts/shortcuts";

type Navigation =
  | { kind: "loading" }
  | { kind: "ready"; listing: DirectoryListing }
  | { kind: "failed"; message: string };

type Addition =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "failed"; message: string }
  | { kind: "duplicate"; message: string; projectId: string };

export function FolderBrowser({
  addProject,
  selectProject,
  open,
  setOpen,
}: {
  addProject: (path: string) => Promise<void>;
  selectProject: (id: string) => void;
  open: boolean;
  setOpen: (value: boolean) => void;
}) {
  const listings = useRef(new Map<string | undefined, DirectoryListing>());
  const [path, setPath] = useState("");
  const [navigation, setNavigation] = useState<Navigation>({ kind: "loading" });
  const [addition, setAddition] = useState<Addition>({ kind: "idle" });
  const [highlighted, setHighlighted] = useState("");
  const listing = navigation.kind === "ready" ? navigation.listing : undefined;
  const loading = navigation.kind === "loading";
  const adding = addition.kind === "saving";
  const error =
    navigation.kind === "failed"
      ? navigation.message
      : addition.kind === "failed" || addition.kind === "duplicate"
        ? addition.message
        : "";
  const { directory, query } = browserInput(path);
  const visible = visibleDirectories(listing, query);
  useEffect(() => {
    if (!open) {
      listings.current.clear();
      setPath("");
      setNavigation({ kind: "loading" });
      setAddition({ kind: "idle" });
      setHighlighted("");
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    function show(next: DirectoryListing) {
      setNavigation({ kind: "ready", listing: next });
      setHighlighted("");
      // Canonical, server-provided display path; retain the typed filter.
      setPath(
        (current) =>
          directoryInput(next.displayPath) + browserInput(current).query,
      );
    }
    const cached = listings.current.get(directory);
    if (cached) {
      show(cached);
      return;
    }
    setNavigation({ kind: "loading" });
    void listDirectories(directory, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        // Remember both the requested path and the server's canonical aliases.
        listings.current.set(directory, next);
        listings.current.set(directoryInput(next.path), next);
        listings.current.set(directoryInput(next.displayPath), next);
        show(next);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setNavigation({ kind: "failed", message: errorMessage(reason) });
        }
      });
    return () => controller.abort();
  }, [directory, open]);
  function changePath(next: string) {
    setPath(next);
    setAddition((current) =>
      current.kind === "saving" ? current : { kind: "idle" },
    );
  }
  function up() {
    if (!loading && listing?.parent) changePath(directoryInput(listing.parent));
  }
  async function add(currentOnly = false) {
    if (adding || loading || !listing) return;
    const target =
      !currentOnly && listing.entries.find((entry) => entry.name === query);
    setAddition({ kind: "saving" });
    try {
      await addProject(target ? target.path : listing.path);
      setAddition({ kind: "idle" });
      setOpen(false);
    } catch (reason) {
      const message = errorMessage(reason);
      if (
        reason instanceof PluginError &&
        reason.code === "project_exists" &&
        existingDetails.check(reason.details)
      ) {
        setAddition({
          kind: "duplicate",
          message,
          projectId: reason.details.projectId,
        });
      } else {
        setAddition({ kind: "failed", message });
      }
    }
  }
  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Add project"
      description="Choose a local folder for your project."
      className="top-[15%] sm:max-w-lg"
    >
      <Command
        label="Folder path"
        shouldFilter={false}
        value={
          visible.some((entry) => entry.path === highlighted)
            ? highlighted
            : (visible[0]?.path ?? "")
        }
        onValueChange={setHighlighted}
        onKeyDown={(event) => {
          if (isModEvent(event) && event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            void add(true);
          } else if (event.key === "Backspace" && !query) {
            event.preventDefault();
            up();
          } else if (event.key === "Tab" && !loading && visible.length) {
            event.preventDefault();
            const folder =
              visible.find((entry) => entry.path === highlighted) ?? visible[0];
            if (folder) changePath(directoryInput(folder.path));
          }
        }}
      >
        <div className="flex items-center gap-1 border-b p-2">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Go up one folder"
            disabled={!listing?.parent || loading}
            onClick={up}
          >
            <ArrowLeft className="size-4.5" />
          </Button>
          <div className="min-w-0 flex-1">
            <CommandInput
              className="text-base"
              aria-label="Folder path"
              value={path}
              onValueChange={changePath}
              placeholder="Loading home folder…"
            />
          </div>
          <Button
            size="sm"
            disabled={adding || loading || !listing}
            onClick={() => void add()}
          >
            Add <Kbd>{modKey}↵</Kbd>
          </Button>
        </div>
        <CommandList aria-busy={loading}>
          {loading ? (
            <div className="flex flex-col gap-2 p-3">
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
            </div>
          ) : (
            <>
              <CommandEmpty className="text-base">
                No directories found.
              </CommandEmpty>
              <CommandGroup heading="Directories">
                {visible.map((folder) => (
                  <CommandItem
                    className="text-base"
                    key={folder.path}
                    value={folder.path}
                    onSelect={() => changePath(directoryInput(folder.path))}
                  >
                    <Folder className="size-4.5" />
                    <span className="min-w-0 flex-1 truncate">
                      {folder.name}
                    </span>
                    {folder.isGitRoot && <Badge variant="outline">Git</Badge>}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
        </CommandList>
        {listing?.truncated && (
          <p
            role="status"
            className="px-3 py-2 text-base text-muted-foreground"
          >
            Showing the first {listing.entries.length.toLocaleString()} folders.
          </p>
        )}
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm"
          >
            <span>{error}</span>
            {addition.kind === "duplicate" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  selectProject(addition.projectId);
                  setOpen(false);
                }}
              >
                Select existing project
              </Button>
            )}
          </div>
        )}
        <KeyHintFooter back />
      </Command>
    </CommandDialog>
  );
}
