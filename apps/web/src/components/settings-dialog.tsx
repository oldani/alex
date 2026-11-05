import { useContext } from "react";
import { ShortcutsContext, ShortcutKbd } from "@/features/shortcuts/shortcuts";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Marker, MarkerContent } from "@/components/ui/marker";

export function SettingsDialog({
  open,
  setOpen,
  dark,
  toggleTheme,
}: {
  open: boolean;
  setOpen: (value: boolean) => void;
  dark: boolean;
  toggleTheme: () => void;
}) {
  const shortcuts = useContext(ShortcutsContext);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Settings & shortcuts</DialogTitle>
          <DialogDescription>Make Alex feel at home.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-3">
          <span>Theme · {dark ? "Dark" : "Light"}</span>
          <Button variant="outline" size="sm" onClick={toggleTheme}>
            Switch to {dark ? "light" : "dark"}
          </Button>
        </div>
        <dl className="flex flex-col gap-3">
          {shortcuts.map((shortcut) => (
            <div
              key={shortcut.id}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <dt>{shortcut.label}</dt>
              <dd>
                <ShortcutKbd id={shortcut.id} />
              </dd>
            </div>
          ))}
        </dl>
        <Marker>
          <MarkerContent>Simulated responses</MarkerContent>
        </Marker>
      </DialogContent>
    </Dialog>
  );
}
