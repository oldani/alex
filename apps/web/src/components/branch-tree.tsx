import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { Popover } from "@base-ui/react/popover";
import { cn } from "cn";
import type { BranchTree } from "@plugins/chat/contract";
import { errorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { useIsMobile } from "@/hooks/use-mobile";
import { branchTree } from "@/features/conversations/commands";
import {
  initialRow,
  layout,
  move,
  type TreeKey,
  type TreeRow,
} from "@/features/conversations/branch-tree";

const KEYS = new Set<string>([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);
/** A spinner only for a slow load: a quick one shows nothing in between. */
const SPINNER_DELAY_MS = 250;

type Load =
  | { kind: "loading" }
  | { kind: "failed"; error: string }
  | { kind: "ready"; tree: BranchTree; rows: TreeRow[] };

/** The tree, loaded each time the picker opens (no live updates). */
function useTree(conversation: string, attempt: number) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [slow, setSlow] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` asks again (Try again).
  useEffect(() => {
    let current = true;
    setLoad({ kind: "loading" });
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), SPINNER_DELAY_MS);
    branchTree(conversation).then(
      (tree) => {
        if (current) setLoad({ kind: "ready", tree, rows: layout(tree) });
      },
      (error) => {
        if (current) setLoad({ kind: "failed", error: errorMessage(error) });
      },
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [conversation, attempt]);
  return { load, slow };
}

/** The picker's body: the tree, with the selection kept by the focused tree element (`aria-activedescendant`). */
function TreeBody({
  conversation,
  title,
  pick,
  onClose,
  treeRef,
  inset,
}: {
  conversation: string;
  title: string;
  pick: (entry: number) => Promise<void>;
  onClose: () => void;
  treeRef: RefObject<HTMLDivElement | null>;
  /** Pixels before a row at depth 0, aligned with the surface's title or edge. */
  inset: number;
}) {
  const [attempt, setAttempt] = useState(0);
  const { load, slow } = useTree(conversation, attempt);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const id = useId();
  const ready = load.kind === "ready" ? load : undefined;
  const rows = ready?.rows ?? [];
  // biome-ignore lint/correctness/useExhaustiveDependencies: start at the position once per load.
  useEffect(() => {
    if (ready) setSelected(initialRow(ready.rows, ready.tree));
  }, [ready?.tree]);
  useEffect(() => {
    if (!ready) return;
    treeRef.current?.focus();
  }, [ready, treeRef]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll whenever the selection moves.
  useEffect(() => {
    document
      .getElementById(`${id}-${selected}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [id, selected, rows]);
  async function choose(index: number) {
    const row = rows[index];
    if (!row || picking) return;
    setPicking(true);
    setError("");
    try {
      await pick(Number(row.node.entry));
      onClose();
    } catch (reason) {
      // A refusal (a run is going) stays in the picker, which stays open.
      setError(errorMessage(reason));
    } finally {
      setPicking(false);
    }
  }
  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (KEYS.has(event.key)) {
      event.preventDefault();
      setSelected((index) => move(rows, index, event.key as TreeKey));
    } else if (event.key === "Enter") {
      event.preventDefault();
      void choose(selected);
    }
  }
  const labelled = (ready?.tree.branches.length ?? 0) > 1;
  return (
    <>
      {load.kind === "loading" ? (
        <div
          role="status"
          className="flex min-h-16 items-center justify-center"
        >
          {slow && <Spinner />}
          <span className="sr-only">Loading branches</span>
        </div>
      ) : load.kind === "failed" ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 p-3 text-base"
        >
          <p>Couldn't load the branches</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Try again
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="p-3 text-base text-muted-foreground">
          No messages yet. Send one to start the tree.
        </p>
      ) : (
        <div
          ref={treeRef}
          role="tree"
          tabIndex={0}
          aria-label="Branches"
          aria-activedescendant={`${id}-${selected}`}
          aria-busy={picking}
          onKeyDown={keyDown}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1 outline-none"
        >
          {rows.map((row, index) => (
            <div key={row.node.entry}>
              {labelled && row.branchStart && (
                <p
                  aria-hidden
                  className="truncate pt-2 pb-0.5 text-[11px] text-muted-foreground"
                  style={{ paddingInlineStart: inset + row.depth * 12 }}
                >
                  {row.label ?? title}
                </p>
              )}
              {/* biome-ignore lint/a11y/useFocusableInteractive: the tree keeps focus; rows are its active descendants. */}
              {/* biome-ignore lint/a11y/useKeyWithClickEvents: keys go to the focused tree. */}
              <div
                id={`${id}-${index}`}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-selected={index === selected}
                aria-label={`${row.node.role === "user" ? "You" : "Alex"}: ${row.node.text}`}
                // Keep focus on the tree.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setSelected(index);
                  void choose(index);
                }}
                className={cn(
                  "flex min-w-0 cursor-default items-baseline gap-2 py-1 pe-3 text-sm pointer-coarse:min-h-11 pointer-coarse:items-center hover:bg-muted/60",
                  index === selected && "bg-muted hover:bg-muted",
                )}
                style={{ paddingInlineStart: inset + row.depth * 12 }}
              >
                <span
                  className={cn(
                    "w-7 shrink-0 text-[11px] text-muted-foreground",
                    row.onPath && "text-foreground/70",
                  )}
                >
                  {row.node.role === "user" ? "You" : "Alex"}
                </span>
                <span
                  className={cn(
                    "min-w-0 truncate",
                    row.onPath
                      ? "font-medium text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {row.node.text}
                </span>
                {row.node.entry === ready?.tree.position && (
                  <span className="ms-auto shrink-0 text-[11px] text-muted-foreground">
                    Now
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="border-t px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}

/**
 * Pick a point to continue from: a popover over the composer on a desktop, a bottom sheet on a phone. Enter (or a
 * click) continues there with pi's rules; Escape closes. Both return focus to the composer.
 */
export function BranchTreePicker({
  conversation,
  title,
  open,
  onClose,
  pick,
  anchor,
}: {
  conversation: string;
  title: string;
  open: boolean;
  onClose: () => void;
  pick: (entry: number) => Promise<void>;
  anchor: RefObject<HTMLTextAreaElement | null>;
}) {
  const mobile = useIsMobile();
  const tree = useRef<HTMLDivElement>(null);
  const body = open && (
    <TreeBody
      conversation={conversation}
      title={title}
      pick={pick}
      onClose={onClose}
      treeRef={tree}
      inset={mobile ? 16 : 12}
    />
  );
  const change = (next: boolean) => {
    if (!next) onClose();
  };
  if (mobile)
    return (
      <Sheet open={open} onOpenChange={change}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          initialFocus={tree}
          finalFocus={anchor}
          className="max-h-[85dvh] gap-0 pb-[env(safe-area-inset-bottom)]"
        >
          <SheetTitle className="px-4 pt-4 pb-2 text-base">Branches</SheetTitle>
          {body}
        </SheetContent>
      </Sheet>
    );
  return (
    <Popover.Root open={open} onOpenChange={change}>
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          side="top"
          align="start"
          sideOffset={8}
          positionMethod="fixed"
          className="z-50 w-(--anchor-width)"
        >
          <Popover.Popup
            aria-label="Branches"
            initialFocus={tree}
            finalFocus={anchor}
            className="flex max-h-[min(60vh,var(--available-height))] flex-col overflow-hidden border bg-popover text-popover-foreground shadow-md"
          >
            {body}
            <div
              data-key-hints
              className="flex flex-wrap items-center gap-3 border-t px-2.5 py-2 text-[11px] text-muted-foreground"
            >
              {[
                ["↑↓", "Move"],
                ["←→", "Branch points"],
                ["↵", "Continue here"],
                ["Esc", "Close"],
              ].map(([keys, hint]) => (
                <span key={hint} className="flex items-center gap-1.5">
                  <Kbd>{keys}</Kbd>
                  {hint}
                </span>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
