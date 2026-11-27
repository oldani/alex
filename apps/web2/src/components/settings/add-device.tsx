import QRCode from "qrcode";
import {
  createMemo,
  createSignal,
  onSettled,
  Show,
  useContext,
} from "solid-js";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ViewPage } from "@/components/ui/view-stack";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { ErrorLine } from "./row";

const loopback = (url: string) => {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return false;
  }
};

/** A one-time sign-in link for another device, with its QR code and expiry. */
export function AddDevice() {
  const state = useContext(AppStateContext);
  const [link, setLink] = createSignal<{ url: string; expires: number }>();
  const [qr, setQr] = createSignal("");
  const [error, setError] = createSignal("");
  const [now, setNow] = createSignal(Date.now());
  onSettled(() => {
    void state.data.devices.addLink(location.origin).then(
      async (value) => {
        setLink(value);
        try {
          setQr(await QRCode.toDataURL(value.url, { margin: 1, width: 192 }));
        } catch {
          setError("Unable to draw the QR code. You can still copy the link.");
        }
      },
      (failure: unknown) => setError(errorText(failure)),
    );
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  });
  const remaining = createMemo(() => {
    const value = link();
    return value ? Math.max(0, Math.round((value.expires - now()) / 1000)) : 0;
  });
  return (
    <ViewPage title="Add a device" mono={false}>
      <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-auto overscroll-contain px-6 py-4 text-sm">
        <Show
          when={link()}
          fallback={<p class="text-muted-foreground">Creating a link…</p>}
        >
          {(value) => (
            <>
              <Show when={qr()}>
                <img
                  src={qr()}
                  alt="Scan to sign in to Alex on another device"
                  class="size-48 rounded-2xl"
                />
              </Show>
              <Field class="flex flex-col gap-1.5">
                <FieldLabel>One-time sign-in link</FieldLabel>
                <Input readonly value={value().url} class="font-mono" />
              </Field>
              <div class="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => navigator.clipboard.writeText(value().url)}
                >
                  Copy
                </Button>
                <span class="font-mono text-xs text-subtle-foreground tabular-nums">
                  {remaining() > 0
                    ? `Expires in ${Math.floor(remaining() / 60)}:${String(remaining() % 60).padStart(2, "0")}`
                    : "Link expired."}
                </span>
              </div>
              <Show when={loopback(value().url)}>
                <p class="text-xs text-muted-foreground">
                  This link uses this computer’s address, so it only works on
                  this computer. Set a public URL to sign in from other devices.
                </p>
              </Show>
            </>
          )}
        </Show>
        <ErrorLine>{error()}</ErrorLine>
      </div>
    </ViewPage>
  );
}
