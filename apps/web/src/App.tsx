import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/layout";
import { ProvidersProvider } from "@/features/providers/use-providers";
import { ConnectionBanner } from "@/components/connection-banner";
import { usePageUpdate } from "@/lib/page-update";

export default function App() {
  usePageUpdate();
  return (
    <TooltipProvider>
      <SidebarProvider className="h-dvh min-h-0">
        <ProvidersProvider>
          <Layout />
        </ProvidersProvider>
      </SidebarProvider>
      <ConnectionBanner />
    </TooltipProvider>
  );
}
