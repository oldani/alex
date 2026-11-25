import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import type { ResourceSource } from "@plugins/resources/contract";
import type { ResourceSummary as Resources } from "@plugins/resources/contract";
import { InputGroupTextarea } from "@/components/ui/input-group";
import {
  ComposerCompletion,
  type CompletionItem,
} from "@/components/composer-completion";
import { menuItems } from "@/features/composer/commands";
import {
  applyFileCompletion,
  atToken,
  referenceSegments,
  slashQuery,
} from "@/features/composer/tokens";
import { useFileSearch } from "@/features/composer/use-file-search";

const LIST_ID = "composer-completion";

/**
 * The message textarea with `@` file and `/` command completion. References are highlighted by a layer drawn
 * behind the (transparent) textarea, so typing, IME composition, and undo stay native; the message is plain text.
 * `onKeyDown` gets keys not handled by completion or reserved for a native newline.
 */
export function ComposerInput({
  value,
  onChange,
  inputRef,
  source,
  resources,
  onKeyDown,
  onCommand,
  disabled,
  placeholder = "Ask Alex to build, fix, or explore… Type @ for files, / for commands",
}: {
  value: string;
  onChange: (value: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  source: ResourceSource;
  resources: Resources | undefined;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** Runs a built-in command (`/tree`, `/review` with its arguments); none outside a conversation. */
  onCommand: ((name: "tree" | "review", args: string) => void) | undefined;
  disabled: boolean;
  placeholder?: string;
}) {
  const [cursor, setCursor] = useState(value.length);
  const [selected, setSelected] = useState(0);
  /** The token Esc closed; typing elsewhere opens completion again. */
  const [dismissed, setDismissed] = useState<string>();
  const [scrollTop, setScrollTop] = useState(0);

  const at = atToken(value, cursor);
  const slash = at ? undefined : slashQuery(value, cursor);
  const tokenKey = at ? `@${at.start}` : slash !== undefined ? "/" : undefined;
  const open = !disabled && tokenKey !== undefined && tokenKey !== dismissed;
  const files = useFileSearch(source, open && at ? at.query : undefined);
  const commands = useMemo(
    () =>
      open && slash !== undefined
        ? menuItems(slash, resources, { conversation: !!onCommand })
        : [],
    [open, slash, resources, onCommand],
  );
  const items: CompletionItem[] = at
    ? files.items.map((item) => ({
        id: `file:${item.path}`,
        label: item.path,
        icon: item.kind,
      }))
    : commands.map((item) => ({
        id: `command:${item.name}`,
        label: `/${item.name}`,
        ...(item.argumentHint ? { hint: item.argumentHint } : {}),
        detail: item.description,
        icon: item.kind,
      }));

  // A new query starts at the top.
  const query = at?.query ?? slash;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the query changes.
  useEffect(() => setSelected(0), [query]);
  useEffect(() => {
    if (dismissed !== undefined && tokenKey !== dismissed)
      setDismissed(undefined);
  }, [tokenKey, dismissed]);

  /** A completion's cursor, applied once its text is rendered (and only to that text). */
  const placed = useRef<{ text: string; cursor: number }>(undefined);
  useLayoutEffect(() => {
    const target = placed.current;
    const element = inputRef.current;
    if (!target || !element) return;
    placed.current = undefined;
    if (element.value === target.text)
      element.setSelectionRange(target.cursor, target.cursor);
  });
  function place(next: string, position: number) {
    placed.current = { text: next, cursor: position };
    onChange(next);
    setCursor(position);
  }
  function pick(index: number) {
    if (at) {
      const item = files.items[index];
      if (!item) return;
      const next = applyFileCompletion(value, cursor, at, item);
      place(next.text, next.cursor);
      return;
    }
    const item = commands[index];
    if (!item) return;
    const rest = value.slice(cursor).replace(/^\S*/, "");
    if (item.kind === "command" && item.name === "review") {
      // The rest of the text is the review's arguments: it moves into the review dialog.
      place("", 0);
      onCommand?.("review", rest.trim());
      return;
    }
    if (item.kind === "command") {
      // Runs in the page: the `/tree` token goes, the rest of the text stays.
      const before = value.slice(0, cursor).replace(/\/\S*$/, "");
      place(before + rest.replace(/^ /, ""), before.length);
      onCommand?.("tree", "");
      return;
    }
    const head = `/${item.name} `;
    place(head + rest.replace(/^ /, ""), head.length);
  }
  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Leave Return to the textarea on touch-first devices, even with suggestions open.
    if (event.key === "Enter" && window.matchMedia("(pointer: coarse)").matches)
      return;
    if (open && !event.nativeEvent.isComposing) {
      const count = items.length;
      if (event.key === "ArrowDown" && count > 0) {
        event.preventDefault();
        setSelected((index) => (index + 1) % count);
        return;
      }
      if (event.key === "ArrowUp" && count > 0) {
        event.preventDefault();
        setSelected((index) => (index - 1 + count) % count);
        return;
      }
      if (
        (event.key === "Enter" || event.key === "Tab") &&
        !event.shiftKey &&
        count > 0
      ) {
        event.preventDefault();
        pick(Math.min(selected, count - 1));
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setDismissed(tokenKey);
        return;
      }
    }
    onKeyDown(event);
  }
  const sync = (element: HTMLTextAreaElement) =>
    setCursor(element.selectionStart);
  const segments = useMemo(() => referenceSegments(value), [value]);
  const highlight = segments.some((segment) => segment.reference);
  const footer = at
    ? files.unavailable
      ? "Choose a project to reference its files"
      : files.error
        ? files.error
        : files.truncated
          ? "Showing the best matches. Keep typing to narrow them."
          : undefined
    : undefined;
  return (
    <div className="relative w-full min-w-0">
      {open && (at ? true : items.length > 0) && (
        <ComposerCompletion
          id={LIST_ID}
          anchor={inputRef}
          label={at ? "Files" : "Commands"}
          items={items}
          selected={Math.min(selected, Math.max(0, items.length - 1))}
          onSelect={pick}
          onHover={setSelected}
          loading={files.loading}
          empty={at ? "No matching files" : "No matching commands"}
          footer={footer}
        />
      )}
      {highlight && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden px-2.5 py-2 text-lg break-words whitespace-pre-wrap text-transparent"
        >
          <div style={{ transform: `translateY(${-scrollTop}px)` }}>
            {segments.map((segment, index) =>
              segment.reference ? (
                <mark
                  // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional and rebuilt from the text.
                  key={index}
                  className="rounded-sm bg-primary/15 text-transparent"
                >
                  {segment.text}
                </mark>
              ) : (
                // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional and rebuilt from the text.
                <span key={index}>{segment.text}</span>
              ),
            )}
            {"\n"}
          </div>
        </div>
      )}
      <InputGroupTextarea
        ref={inputRef}
        aria-label="Message Alex"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? LIST_ID : undefined}
        disabled={disabled}
        placeholder={placeholder}
        className="relative max-h-48 min-h-24 w-full text-lg!"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          sync(event.target);
        }}
        onSelect={(event) => sync(event.currentTarget)}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        onBlur={() => setDismissed(tokenKey)}
        onFocus={() => setDismissed(undefined)}
        onKeyDown={keyDown}
        enterKeyHint="enter"
      />
    </div>
  );
}
