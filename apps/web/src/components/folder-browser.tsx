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
  const [listing, setListing] = useState<DirectoryListing>();
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [highlighted, setHighlighted] = useState("");
  const [error, setError] = useState("");
  const [existing, setExisting] = useState<string>();
  const { directory, query } = browserInput(path);
  const visible = visibleDirectories(listing, query);
  useEffect(() => {
    if (!open) {
      listings.current.clear();
      setPath("");
      setListing(undefined);
      setLoading(true);
      setError("");
      setExisting(undefined);
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError("");
    setExisting(undefined);
    function show(next: DirectoryListing) {
      setListing(next);
      setHighlighted("");
      setLoading(false);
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
    setLoading(true);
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
          setListing(undefined);
          setError(errorMessage(reason));
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [directory, open]);
  function changePath(next: string) {
    setPath(next);
    setError("");
    setExisting(undefined);
  }
  function up() {
    if (!loading && listing?.parent) changePath(directoryInput(listing.parent));
  }
  async function add(currentOnly = false) {
    if (adding || loading || !listing) return;
    const target =
      !currentOnly && listing.entries.find((entry) => entry.name === query);
    setAdding(true);
    setError("");
    try {
      await addProject(target ? target.path : listing.path);
      setOpen(false);
    } catch (reason) {
      setError(errorMessage(reason));
      if (
        reason instanceof PluginError &&
        reason.code === "project_exists" &&
        existingDetails.check(reason.details)
      )
        setExisting(reason.details.projectId);
    } finally {
      setAdding(false);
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
            <ArrowLeft />
          </Button>
          <div className="min-w-0 flex-1">
            <CommandInput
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
              <CommandEmpty>No directories found.</CommandEmpty>
              <CommandGroup heading="Directories">
                {visible.map((folder) => (
                  <CommandItem
                    key={folder.path}
                    value={folder.path}
                    onSelect={() => changePath(directoryInput(folder.path))}
                  >
                    <Folder />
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
          <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
            Showing the first {listing.entries.length.toLocaleString()} folders.
          </p>
        )}
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm"
          >
            <span>{error}</span>
            {existing && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  selectProject(existing);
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
