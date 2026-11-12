import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { subscribeConnection, connectionSnapshot } from "@/lib/chord";

// Observe the shared connection without owning a subscription.
export function ConnectionBanner() {
  const state = useSyncExternalStore(
    subscribeConnection,
    connectionSnapshot,
    connectionSnapshot,
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (state.kind !== "reconnecting") return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [state]);
  if (state.kind !== "reconnecting") return null;
  const seconds = Math.max(0, Math.ceil((state.retryAt - now) / 1000));
  return (
    <div className="fixed inset-x-4 top-4 mx-auto max-w-md">
      <Alert role="status" aria-live="polite">
        <AlertTitle>Can't reach Alex on your computer</AlertTitle>
        <AlertDescription>
          {seconds > 0
            ? `Reconnecting in ${seconds}s. Check that your computer is awake and Tailscale is on.`
            : "Reconnecting…"}
        </AlertDescription>
      </Alert>
    </div>
  );
}
