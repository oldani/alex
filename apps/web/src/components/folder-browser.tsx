import { useEffect, useState } from "react";
import { ArrowLeft, Folder } from "lucide-react";
import type { Workspace } from "@/features/workspace/use-workspace";
import type { Directory } from "@/features/workspace/data";
import {
  normalizePath,
  parentPath,
} from "@/features/workspace/mock-file-system";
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
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { KeyHintFooter, isMac } from "@/features/shortcuts/shortcuts";

export function FolderBrowser({
  ws,
  open,
  setOpen,
}: {
  ws: Workspace;
  open: boolean;
  setOpen: (value: boolean) => void;
}) {
  const [path, setPath] = useState("~/");
  const [directories, setDirectories] = useState<Directory[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [highlighted, setHighlighted] = useState("");
  const [error, setError] = useState("");
  const slash = path.lastIndexOf("/");
  const current = normalizePath(path.slice(0, slash + 1) || "~");
  const query = path.slice(slash + 1);
  const visible = directories.filter(
    (folder) =>
      (!folder.name.startsWith(".") || query.includes(".")) &&
      folder.name.toLowerCase().startsWith(query.toLowerCase()),
  );
  useEffect(() => {
    if (open) {
      setPath("~/");
      setError("");
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError("");
    void ws.data
      .listDirectory(current)
      .then((rows) => {
        if (active) setDirectories(rows);
      })
      .catch((reason) => {
        if (active) {
          setDirectories([]);
          setError(String(reason));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [current, open, ws.data]);
  // An exact full path (including a pasted path) opens without requiring a slash.
  useEffect(() => {
    const exact = directories.find((folder) => folder.name === query);
    if (exact && !loading) setPath(exact.path + "/");
  }, [directories, query, loading]);
  function up() {
    setPath(parentPath(current).replace(/\/$/, "") + "/");
  }
  async function add() {
    if (adding || loading || error) return;
    setAdding(true);
    try {
      await ws.addProject(current);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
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
        shouldFilter={false}
        value={
          visible.some((folder) => folder.path === highlighted)
            ? highlighted
            : (visible[0]?.path ?? "")
        }
        onValueChange={setHighlighted}
        onKeyDown={(event) => {
          if (
            (isMac() ? event.metaKey : event.ctrlKey) &&
            event.key === "Enter"
          ) {
            event.preventDefault();
            event.stopPropagation();
            void add();
          } else if (event.key === "Backspace" && !query) {
            event.preventDefault();
            up();
          } else if (event.key === "Tab" && visible.length) {
            event.preventDefault();
            const folder =
              visible.find((row) => row.path === highlighted) ?? visible[0];
            if (folder) setPath(folder.path + "/");
          }
        }}
      >
        <div className="flex items-center gap-1 border-b p-2">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Go up one folder"
            onClick={up}
          >
            <ArrowLeft />
          </Button>
          <div className="min-w-0 flex-1">
            <CommandInput
              aria-label="Folder path"
              value={path}
              onValueChange={setPath}
            />
          </div>
          <Button
            size="sm"
            disabled={adding || loading || !!error}
            onClick={() => void add()}
          >
            Add <Kbd>{isMac() ? "⌘" : "Ctrl+"}↵</Kbd>
          </Button>
        </div>
        <CommandList>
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
                    onSelect={() => setPath(folder.path + "/")}
                  >
                    <Folder />
                    {folder.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
        </CommandList>
        {error && (
          <p role="alert" className="px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <KeyHintFooter back />
      </Command>
    </CommandDialog>
  );
}
