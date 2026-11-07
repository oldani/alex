import { GeneralSettings } from "@/components/general-settings";
import { ProviderSettings } from "@/components/provider-settings";
import { Plug, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export function SettingsModal({
  open,
  setOpen,
  section,
  setSection,
}: {
  open: boolean;
  setOpen: (value: boolean) => void;
  section: "general" | "providers";
  setSection: (value: "general" | "providers") => void;
}) {
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[calc(100%-4rem)] sm:h-[calc(100dvh-4rem)]">
        <aside className="flex w-36 shrink-0 flex-col gap-4 border-r bg-sidebar p-3 sm:w-56 sm:p-4">
          <DialogTitle>Settings</DialogTitle>
          <nav aria-label="Settings" className="flex flex-col gap-1">
            <Button
              variant={section === "general" ? "secondary" : "ghost"}
              className="w-full justify-start"
              aria-current={section === "general" ? "page" : undefined}
              onClick={() => setSection("general")}
            >
              <Settings data-icon="inline-start" />
              General
            </Button>
            <Button
              variant={section === "providers" ? "secondary" : "ghost"}
              className="w-full justify-start"
              aria-current={section === "providers" ? "page" : undefined}
              onClick={() => setSection("providers")}
            >
              <Plug data-icon="inline-start" />
              Providers
            </Button>
          </nav>
        </aside>
        <section
          aria-labelledby="settings-section-title"
          className="min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6"
        >
          <h2 id="settings-section-title" className="pr-8 text-sm font-medium">
            {section === "general" ? "General" : "Providers"}
          </h2>
          {section === "providers" ? <ProviderSettings /> : <GeneralSettings />}
        </section>
      </DialogContent>
    </Dialog>
  );
}
