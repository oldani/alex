import { useCallback, useEffect, useRef, useState } from "react";
import { LogOut } from "lucide-react";
import QRCode from "qrcode";
import { useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { Devices } from "@plugins/devices/contract";
import { useContract } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { useOptimisticCall } from "@/lib/optimistic";
import { secondsRemaining, countdownText } from "@/features/devices/countdown";
import { useSettingsNav } from "@/features/settings/navigation";
import {
  AddButton,
  itemButton,
  SettingsGroup,
  timeAgo,
} from "@/components/settings-section";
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
import { Button } from "@/components/ui/button";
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
      return true;
    } catch (reason) {
      setError(errorMessage(reason));
      return false;
    } finally {
      setPending(false);
    }
  }, []);
  return { pending, error, setError, run };
}

/** A row that is a destructive or primary action of its own. */
function ActionRow({
  label,
  tone,
  disabled,
  onClick,
}: {
  label: string;
  tone: "destructive" | "primary";
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Item
      className={itemButton}
      render={<button type="button" disabled={disabled} onClick={onClick} />}
    >
      <ItemContent>
        <ItemTitle
          className={
            tone === "destructive"
              ? "text-destructive"
              : "font-medium! text-primary dark:text-chart-2"
          }
        >
          {label}
        </ItemTitle>
      </ItemContent>
      {tone === "primary" && disabled && (
        <ItemActions>
          <Spinner />
        </ItemActions>
      )}
    </Item>
  );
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
      <SettingsGroup
        title="Signed in"
        action={
          <AddButton
            label="Add a device"
            disabled={!ref}
            onClick={() => nav.open({ kind: "add-device" }, "Add a device")}
          />
        }
        description="Tap a device to rename it."
      >
        {!devices && !loadError ? (
          <Item>
            <ItemDescription className="flex items-center gap-2">
              <Spinner /> Loading devices…
            </ItemDescription>
          </Item>
        ) : (
          devices?.map((device) => (
            <Item key={device.id} className="py-0! pr-2!">
              <button
                type="button"
                onClick={() =>
                  nav.open({ kind: "device", id: device.id }, device.label)
                }
                className="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-0.5 self-stretch py-2.5 text-left outline-none"
              >
                <ItemTitle>{device.label}</ItemTitle>
                <ItemDescription>
                  {device.id === current
                    ? "This device"
                    : `Last used ${timeAgo(device.lastUsed)}`}
                </ItemDescription>
              </button>
              {device.id !== current && (
                <ItemActions>
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    aria-label={`Sign out ${device.label}`}
                    disabled={pending || !ref}
                    className="rounded-full text-muted-foreground hover:text-destructive"
                    onClick={() => {
                      if (ref)
                        void run(() =>
                          ref.signOut({ id: device.id }, BACKGROUND_CONTEXT),
                        );
                    }}
                  >
                    <LogOut />
                  </Button>
                </ItemActions>
              )}
            </Item>
          ))
        )}
      </SettingsGroup>
      <SettingsGroup description="Includes this browser. You’ll need a new owner link from your computer to sign in again.">
        <ActionRow
          label="Sign out all devices"
          tone="destructive"
          disabled={pending || !ref}
          onClick={() => setConfirm(true)}
        />
      </SettingsGroup>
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

/** One device: its name, when it was added and used, and signing it out. */
export function DevicePage({ id }: { id: string }) {
  const nav = useSettingsNav();
  const { ref } = useContract(Devices, {});
  const { error, setError, run } = useDeviceAction();
  const fail = useCallback(
    (reason: unknown) => setError(errorMessage(reason)),
    [setError],
  );
  const [devices, guessName] = useOptimisticCall(
    useWatch(ref?.devices),
    (list, edit: { id: string; label: string }) =>
      list?.map((d) => (d.id === edit.id ? { ...d, label: edit.label } : d)),
    fail,
  );
  const current = useWatch(ref?.current);
  const device = devices?.find((d) => d.id === id);
  // The draft while editing; undefined shows the saved name.
  const [name, setName] = useState<string>();
  if (!device) return null;
  function save() {
    const label = (name ?? "").trim();
    setName(undefined);
    if (!ref || !label || label === device?.label) return;
    setError("");
    // Shown at once; the call awaits the devices file, a failure rolls back.
    guessName({ id, label }, () =>
      ref.rename({ id, label }, BACKGROUND_CONTEXT),
    );
  }
  return (
    <>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <SettingsGroup
        title="Name"
        description="Choose a name you’ll recognize later."
      >
        <form
          className="px-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
            (document.activeElement as HTMLElement | null)?.blur();
          }}
        >
          <input
            aria-label="Device name"
            value={name ?? device.label}
            maxLength={160}
            required
            enterKeyHint="done"
            onChange={(event) => setName(event.target.value)}
            onBlur={save}
            className="h-11 w-full bg-transparent text-[15px] outline-none"
          />
        </form>
      </SettingsGroup>
      <SettingsGroup>
        <Item>
          <ItemContent>
            <ItemTitle>Added</ItemTitle>
          </ItemContent>
          <ItemActions className="text-sm text-muted-foreground">
            {new Date(device.created).toLocaleDateString()}
          </ItemActions>
        </Item>
        <Item>
          <ItemContent>
            <ItemTitle>Last used</ItemTitle>
          </ItemContent>
          <ItemActions className="text-sm text-muted-foreground">
            {id === current ? "Now" : timeAgo(device.lastUsed)}
          </ItemActions>
        </Item>
      </SettingsGroup>
      {id !== current && (
        <SettingsGroup>
          <ActionRow
            label="Sign out this device"
            tone="destructive"
            disabled={!ref}
            onClick={() => {
              if (ref)
                void run(() => ref.signOut({ id }, BACKGROUND_CONTEXT)).then(
                  (ok) => {
                    if (ok) nav.back();
                  },
                );
            }}
          />
        </SettingsGroup>
      )}
    </>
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
      <p className="px-1 text-sm leading-relaxed text-muted-foreground">
        Scan the code or open the link on your other device. It works once, for
        10 minutes. Anyone with it can sign in.
      </p>
      {localOnly && (
        <p className="px-1 text-sm text-muted-foreground">
          This link only works from this machine. Set ALEX_PUBLIC_URL to your
          HTTPS address to add a phone.
        </p>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-col items-center gap-3 self-center rounded-2xl bg-white p-4 ring-1 ring-border/60">
        <div className="flex size-52 items-center justify-center">
          {live && qr ? (
            <img
              src={qr}
              width={208}
              height={208}
              alt="Scan to sign in to Alex on another device"
            />
          ) : link && !live ? (
            <p className="text-sm text-neutral-500">Link expired.</p>
          ) : (
            <Spinner className="text-neutral-400" />
          )}
        </div>
        <p className="text-sm text-neutral-500 tabular-nums">
          {live ? `Expires in ${countdownText(remaining)}` : "\u00a0"}
        </p>
      </div>
      {live && (
        <SettingsGroup title="One-time sign-in link">
          <Item>
            <ItemContent className="min-w-0">
              <ItemTitle className="block! w-full truncate font-mono text-xs!">
                {link.url}
              </ItemTitle>
            </ItemContent>
            <ItemActions>
              <Button variant="secondary" size="sm" onClick={() => void copy()}>
                {copied || "Copy"}
              </Button>
            </ItemActions>
          </Item>
        </SettingsGroup>
      )}
      <SettingsGroup>
        <ActionRow
          label="Create new link"
          tone="primary"
          disabled={pending || !ref}
          onClick={create}
        />
      </SettingsGroup>
    </>
  );
}
