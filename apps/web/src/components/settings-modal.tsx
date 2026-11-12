import { GeneralSettings } from "@/components/general-settings";
import { ProviderSettings } from "@/components/provider-settings";
import { DevicesSettings } from "@/components/devices-settings";
import { Smartphone, Plug, Settings } from "lucide-react";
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
  section: "general" | "providers" | "devices";
  setSection: (value: "general" | "providers" | "devices") => void;
}) {
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex flex-col sm:flex-row h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[calc(100%-4rem)] sm:h-[calc(100dvh-4rem)]">
        <aside className="flex shrink-0 flex-col gap-4 border-b bg-sidebar p-3 sm:w-56 sm:border-b-0 sm:border-r sm:p-4">
          <DialogTitle>Settings</DialogTitle>
          <nav aria-label="Settings" className="flex gap-1 sm:flex-col">
            <Button
              variant={section === "general" ? "secondary" : "ghost"}
              className="min-w-0 flex-1 justify-center sm:justify-start sm:w-full sm:flex-none"
              aria-current={section === "general" ? "page" : undefined}
              onClick={() => setSection("general")}
            >
              <Settings data-icon="inline-start" className="hidden sm:block" />
              General
            </Button>
            <Button
              variant={section === "providers" ? "secondary" : "ghost"}
              className="min-w-0 flex-1 justify-center sm:justify-start sm:w-full sm:flex-none"
              aria-current={section === "providers" ? "page" : undefined}
              onClick={() => setSection("providers")}
            >
              <Plug data-icon="inline-start" className="hidden sm:block" />
              Providers
            </Button>
            <Button
              variant={section === "devices" ? "secondary" : "ghost"}
              className="min-w-0 flex-1 justify-center sm:justify-start sm:w-full sm:flex-none"
              aria-current={section === "devices" ? "page" : undefined}
              onClick={() => setSection("devices")}
            >
              <Smartphone
                data-icon="inline-start"
                className="hidden sm:block"
              />
              Devices
            </Button>
          </nav>
        </aside>
        <section
          aria-labelledby="settings-section-title"
          className="min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6"
        >
          <h2 id="settings-section-title" className="pr-8 text-sm font-medium">
            {section === "general"
              ? "General"
              : section === "devices"
                ? "Devices"
                : "Providers"}
          </h2>
          {section === "providers" ? (
            <ProviderSettings />
          ) : section === "devices" ? (
            <DevicesSettings />
          ) : (
            <GeneralSettings />
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}
