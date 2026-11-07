import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/layout";
import { ConnectionBanner } from "@/components/connection-banner";

export default function App() {
  return (
    <TooltipProvider>
      <SidebarProvider className="h-dvh min-h-0">
        <Layout />
      </SidebarProvider>
      <ConnectionBanner />
    </TooltipProvider>
  );
}
