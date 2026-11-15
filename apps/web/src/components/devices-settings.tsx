import { useCallback, useEffect, useRef, useState } from "react";
import { LogOut, Pencil, Plus } from "lucide-react";
import QRCode from "qrcode";
import { useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { Devices } from "@plugins/devices/contract";
import { useContract } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { useOptimisticCall } from "@/lib/optimistic";
import { secondsRemaining, countdownText } from "@/features/devices/countdown";
import { useSettingsNav } from "@/features/settings/navigation";
import { SettingsSection } from "@/components/settings-section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";

/** Runs one device call at a time and keeps its error for the page. */
function useDeviceAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async (call: () => Promise<unknown>) => {
    setPending(true);
    setError("");
    try {
      await call();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }, []);
  return { pending, error, setError, run };
}

export function DevicesSettings() {
  const nav = useSettingsNav();
  const { ref, error: loadError } = useContract(Devices, {});
  const devices = useWatch(ref?.devices);
  const current = useWatch(ref?.current);
  const { pending, error, run } = useDeviceAction();
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      {(error || loadError) && (
        <Alert variant="destructive">
          <AlertDescription>{error || loadError}</AlertDescription>
        </Alert>
      )}
      {!devices && !loadError ? (
        <p role="status" className="flex items-center gap-2 text-sm">
          <Spinner /> Loading devices…
        </p>
      ) : (
        <SettingsSection
          title="Signed in"
          action={
            <Button
              variant="ghost"
              size="sm"
              disabled={!ref}
              onClick={() => nav.open({ kind: "add-device" }, "Add a device")}
            >
              <Plus data-icon="inline-start" />
              Add
            </Button>
          }
          description="These browsers can access everything in Alex."
        >
          {devices?.map((device) => (
            <Item key={device.id} size="sm">
              <ItemContent className="min-w-0">
                <ItemTitle>
                  {device.label}
                  {device.id === current && (
                    <Badge variant="secondary">This device</Badge>
                  )}
                </ItemTitle>
                <ItemDescription>
                  Last used {new Date(device.lastUsed).toLocaleString()}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Rename ${device.label}`}
                  onClick={() =>
                    nav.open({ kind: "device", id: device.id }, device.label)
                  }
                >
                  <Pencil />
                </Button>
                {device.id !== current && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Sign out ${device.label}`}
                    disabled={pending || !ref}
                    onClick={() => {
                      if (ref)
                        void run(() =>
                          ref.signOut({ id: device.id }, BACKGROUND_CONTEXT),
                        );
                    }}
                  >
                    <LogOut />
                  </Button>
                )}
              </ItemActions>
            </Item>
          ))}
        </SettingsSection>
      )}
      <Button
        variant="destructive"
        className="self-start"
        disabled={pending || !ref}
        onClick={() => setConfirm(true)}
      >
        Sign out all devices
      </Button>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out all devices?</AlertDialogTitle>
            <AlertDialogDescription>
              This includes this browser. You’ll need a new owner link from your
              computer to sign in again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending || !ref}
              onClick={() => {
                setConfirm(false);
                if (ref) void run(() => ref.signOutAll(BACKGROUND_CONTEXT));
              }}
            >
              Sign out all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** Renames one device. */
export function DevicePage({ id }: { id: string }) {
  const nav = useSettingsNav();
  const { ref } = useContract(Devices, {});
  const [error, setError] = useState("");
  const fail = useCallback(
    (reason: unknown) => setError(errorMessage(reason)),
    [],
  );
  const [devices, guessName] = useOptimisticCall(
    useWatch(ref?.devices),
    (list, edit: { id: string; label: string }) =>
      list?.map((d) => (d.id === edit.id ? { ...d, label: edit.label } : d)),
    fail,
  );
  const device = devices?.find((d) => d.id === id);
  const [name, setName] = useState<string>();
  if (!device) return null;
  const label = (name ?? device.label).trim();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ref || !label) return;
        setError("");
        // Shown at once; the call awaits the devices file, a failure rolls back.
        guessName({ id, label }, () =>
          ref.rename({ id, label }, BACKGROUND_CONTEXT),
        );
        nav.back();
      }}
    >
      <Field data-invalid={!!error || undefined}>
        <FieldLabel htmlFor="device-name">Device name</FieldLabel>
        <Input
          id="device-name"
          value={name ?? device.label}
          maxLength={160}
          required
          enterKeyHint="done"
          aria-invalid={!!error || undefined}
          onChange={(event) => setName(event.target.value)}
        />
        <FieldDescription>
          {error || "Choose a name you’ll recognize later."}
        </FieldDescription>
      </Field>
      <Button
        type="submit"
        className="self-start"
        disabled={!label || label === device.label}
      >
        Save name
      </Button>
    </form>
  );
}

/** A one-time sign-in link and its QR code, made as the page opens. */
export function AddDevicePage() {
  const { ref } = useContract(Devices, {});
  const localOnly = useWatch(ref?.localOnly);
  const { pending, error, setError, run } = useDeviceAction();
  const [link, setLink] = useState<{ url: string; expires: number }>();
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState("");
  const [now, setNow] = useState(Date.now);
  const remaining = link ? secondsRemaining(link.expires, now) : 0;
  const create = useCallback(() => {
    if (ref)
      void run(async () =>
        setLink(
          await ref.addLink({ origin: location.origin }, BACKGROUND_CONTEXT),
        ),
      );
  }, [ref, run]);
  // Opening the page asks for a link; the ref survives StrictMode's second run.
  const started = useRef(false);
  useEffect(() => {
    if (!ref || started.current) return;
    started.current = true;
    create();
  }, [ref, create]);
  useEffect(() => {
    if (!link) return;
    setNow(Date.now());
    setCopied("");
    setQr("");
    let active = true;
    void QRCode.toDataURL(link.url, {
      width: 256,
      margin: 2,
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
  }, [link, setError]);
  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied("Copied");
    } catch {
      setCopied("Select the link to copy it.");
    }
  }
  const live = link && remaining > 0;
  return (
    <>
      {localOnly && (
        <Alert>
          <AlertDescription>
            This link only works from this machine. Set ALEX_PUBLIC_URL to your
            HTTPS address to add a phone.
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Scan on your other device</CardTitle>
          <CardDescription>
            {live
              ? `The link works once and expires in ${countdownText(remaining)}. Anyone with it can sign in.`
              : link
                ? "Link expired. Create a new one."
                : "Creating a one-time sign-in link…"}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center">
          <div className="flex size-52 items-center justify-center rounded-xl bg-white p-2">
            {live && qr ? (
              <img
                src={qr}
                width={192}
                height={192}
                alt="Scan to sign in to Alex on another device"
              />
            ) : (
              !link && <Spinner />
            )}
          </div>
        </CardContent>
        {live && (
          <CardContent>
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
          </CardContent>
        )}
        <CardFooter className="flex flex-wrap gap-2">
          {live && (
            <Button variant="outline" onClick={() => void copy()}>
              {copied || "Copy link"}
            </Button>
          )}
          <Button
            variant={live ? "ghost" : "default"}
            disabled={pending || !ref}
            onClick={create}
          >
            {pending && <Spinner data-icon="inline-start" />}
            New link
          </Button>
        </CardFooter>
      </Card>
    </>
  );
}
