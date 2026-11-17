import { createContext, useContext, useEffect, useRef } from "react";
import { Kbd, KbdGroup } from "@/components/ui/kbd";

export type Combo = {
  key: string;
  mod?: boolean;
  alt?: boolean;
  shift?: boolean;
};
export type ShortcutId =
  | "new"
  | "palette"
  | "sidebar"
  | "composer"
  | "search"
  | "previous"
  | "next"
  | "project"
  | "model"
  | "thinking"
  | "showThinking"
  | "tools"
  | "stop"
  | "settle"
  | "tree"
  | "add"
  | "theme"
  | "waiting";
export type Shortcut = {
  id: ShortcutId;
  label: string;
  combos: Combo[];
  scope: "global" | "composer";
  enabled: boolean;
  /** Shown in the command palette. */
  palette: boolean;
  /** `index` is the digit pressed, zero-based, for the waiting shortcut. */
  action: (index: number) => void;
};
export type ShortcutActions = Record<
  Exclude<ShortcutId, "waiting">,
  () => void
> & {
  waiting: (index: number) => void;
};

const digits = Array.from({ length: 9 }, (_, index) => String(index + 1));

export function createShortcuts(
  actions: ShortcutActions,
  state: { running: boolean; hasConversation: boolean; waitingCount: number },
): Shortcut[] {
  const row = (
    id: ShortcutId,
    label: string,
    combos: Combo[],
    enabled = true,
    scope: Shortcut["scope"] = "global",
  ): Shortcut => ({
    id,
    label,
    combos,
    scope,
    enabled,
    palette: true,
    action: actions[id],
  });
  return [
    // ⌘N and ⌘P are reserved in browser tabs, so they keep an alternate.
    row("new", "New chat", [
      { key: "n", mod: true },
      { key: "o", mod: true, shift: true },
    ]),
    row("palette", "Command palette", [{ key: "k", mod: true }]),
    row("sidebar", "Toggle sidebar", [{ key: "b", mod: true }]),
    row("composer", "Focus composer", [{ key: "l", mod: true }]),
    row("search", "Search conversations", [
      { key: "f", mod: true, shift: true },
    ]),
    row("previous", "Previous conversation", [{ key: "ArrowUp", alt: true }]),
    row("next", "Next conversation", [{ key: "ArrowDown", alt: true }]),
    {
      ...row(
        "waiting",
        "Jump to waiting conversation",
        digits.map((key) => ({ key, mod: true })),
        state.waitingCount > 0,
      ),
      palette: false,
    },
    row(
      "project",
      "Switch project",
      [
        { key: "p", mod: true },
        { key: "p", mod: true, shift: true },
      ],
      !state.hasConversation,
    ),
    row("model", "Cycle model", [{ key: "m", mod: true, shift: true }]),
    row("thinking", "Cycle thinking", [{ key: "t", mod: true, shift: true }]),
    row("showThinking", "Toggle thinking blocks", [
      { key: "h", mod: true, shift: true },
    ]),
    row("tools", "Expand / collapse tool output", [{ key: "o", mod: true }]),
    row("stop", "Stop run", [{ key: "Escape" }], state.running, "composer"),
    row(
      "settle",
      "Settle / reopen conversation",
      [{ key: "Enter", mod: true, shift: true }],
      state.hasConversation && !state.running,
    ),
    row("tree", "Branch tree", [], state.hasConversation),
    row("add", "Add project", [{ key: "n", mod: true, shift: true }]),
    row("theme", "Toggle theme", [{ key: "d" }]),
  ];
}
export const ShortcutsContext = createContext<Shortcut[]>([]);
export const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
export const modKey = isMac ? "⌘" : "Ctrl+";
export function isModEvent(event: { metaKey: boolean; ctrlKey: boolean }) {
  return isMac ? event.metaKey : event.ctrlKey;
}
function eventKey(event: KeyboardEvent) {
  if (event.code.startsWith("Key")) return event.code.slice(3).toLowerCase();
  if (event.code.startsWith("Digit")) return event.code.slice(5);
  if (event.code === "Slash") return "/";
  return event.key;
}
export function matchesCombo(event: KeyboardEvent, combo: Combo) {
  return (
    eventKey(event) === combo.key &&
    isModEvent(event) === Boolean(combo.mod) &&
    (isMac ? event.ctrlKey : event.metaKey) === false &&
    event.altKey === Boolean(combo.alt) &&
    event.shiftKey === Boolean(combo.shift)
  );
}
function findShortcut(shortcuts: Shortcut[], event: KeyboardEvent) {
  for (const shortcut of shortcuts) {
    const index = shortcut.combos.findIndex((combo) =>
      matchesCombo(event, combo),
    );
    if (index >= 0) return { shortcut, index };
  }
  return null;
}
// Overlays (dialogs, sheets, menus, selects) take focus and own their keys.
const overlay =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
/** One stable window listener that always reads the latest shortcut table. */
export function useShortcutHandler(shortcuts: Shortcut[]) {
  const latest = useRef(shortcuts);
  latest.current = shortcuts;
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest(overlay)) return;
      const match = findShortcut(latest.current, event);
      if (!match) return;
      const { shortcut, index } = match;
      const typing = Boolean(
        target?.isContentEditable || target?.closest("input, textarea"),
      );
      if (shortcut.id === "theme" && (typing || event.repeat)) return;
      if (shortcut.scope === "composer" && !target?.closest("[data-composer]"))
        return;
      event.preventDefault();
      if (shortcut.enabled) shortcut.action(index);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
export function comboLabel(combo: Combo) {
  const key =
    { ArrowUp: "↑", ArrowDown: "↓", Enter: "↵", Escape: "Esc" }[combo.key] ??
    combo.key.toUpperCase();
  return (
    (combo.mod ? modKey : "") +
    (combo.alt ? (isMac ? "⌥" : "Alt+") : "") +
    (combo.shift ? "⇧" : "") +
    key
  );
}
export function ShortcutKbd({ id }: { id: ShortcutId }) {
  const row = useContext(ShortcutsContext).find(
    (shortcut) => shortcut.id === id,
  );
  const combos =
    id === "waiting" ? [{ key: "1–9", mod: true }] : (row?.combos ?? []);
  return (
    <KbdGroup>
      {combos.map((combo) => (
        <Kbd key={comboLabel(combo)}>{comboLabel(combo)}</Kbd>
      ))}
    </KbdGroup>
  );
}
export function KeyHintFooter({ back = false }: { back?: boolean }) {
  return (
    <div
      data-key-hints
      className="flex flex-wrap items-center gap-2 border-t p-2 text-xs text-muted-foreground"
    >
      <Kbd>↑↓</Kbd> Navigate · <Kbd>↵</Kbd> Select ·{" "}
      {back && (
        <>
          <Kbd>⌫</Kbd> Back ·{" "}
        </>
      )}
      <Kbd>Esc</Kbd> Close
    </div>
  );
}
