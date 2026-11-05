import { createContext, useContext, useLayoutEffect } from "react";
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
  | "stop"
  | "settle"
  | "add"
  | "settings"
  | "theme"
  | `waiting-${number}`;
export type Shortcut = {
  id: ShortcutId;
  label: string;
  combos: Combo[];
  scope: "global" | "composer";
  enabled: () => boolean;
  action: () => void;
};
export type ShortcutActions = Record<
  Exclude<ShortcutId, `waiting-${number}`>,
  () => void
> & { waiting: (index: number) => void };
export function createShortcuts(
  actions: ShortcutActions,
  state: { running: boolean; hasThread: boolean; waitingCount: number },
): Shortcut[] {
  const row = (
    id: Exclude<ShortcutId, `waiting-${number}`>,
    label: string,
    combos: Combo[],
    enabled = true,
    scope: Shortcut["scope"] = "global",
  ): Shortcut => ({
    id,
    label,
    combos,
    scope,
    enabled: () => enabled,
    action: actions[id],
  });
  return [
    row("new", "New chat", [
      { key: "n", mod: true },
      { key: "o", mod: true, shift: true },
    ]),
    row("palette", "Command palette", [{ key: "k", mod: true }]),
    row("sidebar", "Toggle sidebar", [{ key: "b", mod: true }]),
    row("composer", "Focus composer", [{ key: "l", mod: true }]),
    row("search", "Search threads", [{ key: "f", mod: true, shift: true }]),
    row("previous", "Previous thread", [{ key: "ArrowUp", alt: true }]),
    row("next", "Next thread", [{ key: "ArrowDown", alt: true }]),
    ...Array.from({ length: 9 }, (_, index): Shortcut => ({
      id: `waiting-${index + 1}`,
      label: `Jump to waiting thread ${index + 1}`,
      combos: [
        { key: String(index + 1), mod: true },
        { key: String(index + 1), mod: true, alt: true },
      ],
      scope: "global",
      enabled: () => index < state.waitingCount,
      action: () => actions.waiting(index),
    })),
    row(
      "project",
      "Switch project",
      [
        { key: "p", mod: true },
        { key: "p", mod: true, shift: true },
      ],
      !state.hasThread,
    ),
    row("model", "Cycle model", [{ key: "m", mod: true, shift: true }]),
    row("thinking", "Cycle thinking", [
      { key: "t", mod: true, shift: true },
      { key: "t", mod: true, alt: true },
    ]),
    row("stop", "Stop run", [{ key: "Escape" }], state.running, "composer"),
    row(
      "settle",
      "Settle / reopen thread",
      [{ key: "Enter", mod: true, shift: true }],
      state.hasThread && !state.running,
    ),
    row("add", "Add project", [
      { key: "n", mod: true, shift: true },
      { key: "n", mod: true, alt: true },
    ]),
    row("settings", "Settings", [{ key: "/", mod: true }], false),
    row("theme", "Toggle theme", [{ key: "d" }]),
  ];
}
export const ShortcutsContext = createContext<Shortcut[]>([]);
export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
function eventKey(event: KeyboardEvent) {
  if (event.code.startsWith("Key")) return event.code.slice(3).toLowerCase();
  if (event.code.startsWith("Digit")) return event.code.slice(5);
  if (event.code === "Slash") return "/";
  return event.key;
}
export function matchesCombo(event: KeyboardEvent, combo: Combo) {
  return (
    eventKey(event) === combo.key &&
    (isMac() ? event.metaKey : event.ctrlKey) === Boolean(combo.mod) &&
    (isMac() ? event.ctrlKey : event.metaKey) === false &&
    event.altKey === Boolean(combo.alt) &&
    event.shiftKey === Boolean(combo.shift)
  );
}
export function useShortcutHandler(shortcuts: Shortcut[], modalOpen: boolean) {
  useLayoutEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.isComposing) return;
      const shortcut = shortcuts.find((row) =>
        row.combos.some((combo) => matchesCombo(event, combo)),
      );
      if (!shortcut) return;
      // Own matched keys in capture phase so SidebarProvider's built-in ⌘B
      // cannot toggle behind a modal or handle the same shortcut twice.
      const modal =
        modalOpen ||
        Boolean(
          document.querySelector(
            '[role="dialog"][data-open], [role="alertdialog"][data-open]',
          ),
        );
      const menu = Array.from(
        document.querySelectorAll(
          '[role="menu"], [role="listbox"], [data-slot="popover-content"][data-open]',
        ),
      ).some((element) => !element.closest("[data-closed]"));
      if (modal || menu) {
        if (event.key !== "Escape" && shortcut.id !== "theme") {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
      const typing =
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          Boolean(event.target.closest("input, textarea")));
      if (shortcut.id === "theme" && (typing || event.repeat)) return;
      if (
        shortcut.scope === "composer" &&
        !(
          event.target instanceof HTMLElement &&
          event.target.closest("[data-composer]")
        )
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (shortcut.enabled()) shortcut.action();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [shortcuts, modalOpen]);
}
export function comboLabel(combo: Combo) {
  const key =
    { ArrowUp: "↑", ArrowDown: "↓", Enter: "↵", Escape: "Esc" }[combo.key] ??
    combo.key.toUpperCase();
  return (
    (combo.mod ? (isMac() ? "⌘" : "Ctrl+") : "") +
    (combo.alt ? (isMac() ? "⌥" : "Alt+") : "") +
    (combo.shift ? "⇧" : "") +
    key
  );
}
export function ShortcutKbd({ id }: { id: ShortcutId }) {
  const row = useContext(ShortcutsContext).find(
    (shortcut) => shortcut.id === id,
  );
  return (
    <KbdGroup>
      {row?.combos.map((combo) => (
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
