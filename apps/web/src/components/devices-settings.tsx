import { useEffect, useState } from "react";
import { useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { compile, obj, str } from "@earendil-works/pi-schema";
import QRCode from "qrcode";
import { Devices } from "../../../backend/plugins/devices/contract";
import { useContract } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { secondsRemaining, countdownText } from "@/features/devices/countdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

const sessionCheck = compile(obj({ device: str(), origin: str() }));
type DeviceSession = { device: string; origin: string };
export function DevicesSettings() {
  const [session, setSession] = useState<DeviceSession>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: explicit retry of the HTTP authentication bootstrap.
  useEffect(() => {
    const abort = new AbortController();
    setError("");
    void fetch("/owner/session", { signal: abort.signal })
      .then(async (response) => {
        if (response.status === 401) {
          location.replace("/signin");
          return;
        }
        const value: unknown = await response.json();
        if (!response.ok || !sessionCheck.check(value))
          throw new Error("Unable to load this device");
        if (!abort.signal.aborted) setSession(value);
      })
      .catch((error) => {
        if (!abort.signal.aborted) setError(errorMessage(error));
      });
    return () => abort.abort();
  }, [revision]);
  if (session) return <DeviceList session={session} />;
  return (
    <div className="mt-6 flex flex-col gap-3">
      {error ? (
        <>
          <p role="alert">{error}</p>
          <Button variant="outline" onClick={() => setRevision((n) => n + 1)}>
            Try again
          </Button>
        </>
      ) : (
        <p role="status">
          <Spinner /> Loading devices…
        </p>
      )}
    </div>
  );
}
function DeviceList({ session }: { session: DeviceSession }) {
  const { ref, error: loadError } = useContract(Devices, session);
  const devices = useWatch(ref?.devices);
  const current = useWatch(ref?.current);
  const localOnly = useWatch(ref?.localOnly);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [rename, setRename] = useState<{ id: string; label: string }>();
  const [link, setLink] = useState<{ url: string; expires: number }>();
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState("");
  const [now, setNow] = useState(Date.now);
  const remaining = link ? secondsRemaining(link.expires, now) : 0;
  useEffect(() => {
    if (!link) return;
    setNow(Date.now());
    setCopied("");
    setQr("");
    let active = true;
    void QRCode.toDataURL(link.url, {
      width: 256,
      margin: 4,
      errorCorrectionLevel: "M",
    }).then(
      (value) => {
        if (active) setQr(value);
      },
      () => {
        if (active)
          setError("Unable to draw the QR code. You can still copy the link.");
      },
    );
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [link]);
  async function action(run: () => Promise<unknown>) {
    setPending(true);
    setError("");
    try {
      await run();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }
  async function add() {
    if (!ref) return;
    await action(async () => {
      setLink(await ref.addLink(BACKGROUND_CONTEXT));
    });
  }
  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied("Copied");
    } catch {
      setCopied("Select the link and copy it.");
    }
  }
  return (
    <div className="mt-6 flex max-w-2xl flex-col gap-6">
      <p className="text-sm text-muted-foreground">
        These browsers can access everything in Alex. Sign out any device you no
        longer use.
      </p>
      {(error || loadError) && (
        <p role="alert" className="text-sm text-destructive">
          {error || loadError}
        </p>
      )}
      {!devices && !loadError && (
        <p role="status">
          <Spinner /> Loading devices…
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {devices?.map((device) => (
          <li
            key={device.id}
            className="flex flex-col gap-3 rounded-lg border p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="break-words text-sm font-medium">
                {device.label}
              </h3>
              {device.id === current && (
                <Badge variant="secondary">This device</Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Added {new Date(device.created).toLocaleString()} · Last used{" "}
              {new Date(device.lastUsed).toLocaleString()}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={pending}
                onClick={() =>
                  setRename({ id: device.id, label: device.label })
                }
              >
                Rename
              </Button>
              <Button
                variant="ghost"
                disabled={pending || !ref}
                onClick={() => {
                  if (ref)
                    void action(() =>
                      ref.signOut({ id: device.id }, BACKGROUND_CONTEXT),
                    );
                }}
              >
                Sign out
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <section
        aria-labelledby="add-device-title"
        className="flex flex-col gap-3 rounded-lg border p-4"
      >
        <h3 id="add-device-title" className="text-sm font-medium">
          Add a device
        </h3>
        <p className="text-sm text-muted-foreground">
          Open the link or scan the QR code on your other device. The link works
          once, for 10 minutes. Anyone with it can sign in.
        </p>
        {localOnly && (
          <p className="text-sm text-muted-foreground">
            This link only works from this machine. Set ALEX_PUBLIC_URL to your
            HTTPS address to add a phone.
          </p>
        )}
        {link && remaining > 0 && (
          <>
            {qr && (
              <img
                src={qr}
                width={256}
                height={256}
                alt="Scan to sign in to Alex on another device"
                className="max-w-full self-start"
              />
            )}
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="device-link">
                  One-time sign-in link
                </FieldLabel>
                <Input
                  id="device-link"
                  value={link.url}
                  readOnly
                  onFocus={(event) => event.currentTarget.select()}
                />
              </Field>
            </FieldGroup>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => void copy()}>
                Copy link
              </Button>
              <span role="status" className="text-sm">
                {copied}
              </span>
            </div>
          </>
        )}
        {link && (
          <p className="text-sm text-muted-foreground">
            {remaining > 0
              ? `Expires in ${countdownText(remaining)}`
              : "Link expired. Generate a new one."}
          </p>
        )}
        <Button
          variant="outline"
          className="self-start"
          disabled={pending || !ref}
          onClick={() => void add()}
        >
          {pending && <Spinner />}
          {link ? "Generate new" : "Create sign-in link"}
        </Button>
      </section>
      <Button
        variant="destructive"
        className="self-start"
        disabled={pending || !ref}
        onClick={() => setConfirm(true)}
      >
        Sign out all devices
      </Button>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent>
          <DialogTitle>Sign out all devices?</DialogTitle>
          <DialogDescription>
            This includes this browser. You’ll need a new owner link from your
            computer to sign in again.
          </DialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending || !ref}
              onClick={() => {
                if (ref) void action(() => ref.signOutAll(BACKGROUND_CONTEXT));
              }}
            >
              Sign out all
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!rename}
        onOpenChange={(open) => {
          if (!open) setRename(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Rename device</DialogTitle>
          <DialogDescription>
            Choose a name you’ll recognize later.
          </DialogDescription>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (ref && rename)
                void action(async () => {
                  await ref.rename(rename, BACKGROUND_CONTEXT);
                  setRename(undefined);
                });
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="device-name">Device name</FieldLabel>
                <Input
                  id="device-name"
                  value={rename?.label ?? ""}
                  maxLength={160}
                  required
                  onChange={(event) =>
                    setRename((value) =>
                      value ? { ...value, label: event.target.value } : value,
                    )
                  }
                />
              </Field>
            </FieldGroup>
            <Button type="submit" disabled={pending || !rename?.label.trim()}>
              Save name
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
