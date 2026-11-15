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
  SettingsAddButton,
  SettingsConfirm,
  SettingsGroup,
  SettingsRow,
  SettingsRowAction,
  timeAgo,
} from "@/components/settings-list";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

const key = (id: string) => `device:${id}`;

export function DevicesSettings() {
  const nav = useSettingsNav();
  const { ref, error: loadError } = useContract(Devices, {});
  const devices = useWatch(ref?.devices)?.filter((d) => !nav.hidden(key(d.id)));
  const current = useWatch(ref?.current);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  async function signOutAll() {
    setPending(true);
    setError("");
    try {
      if (!ref) throw new Error("Devices are still loading");
      await ref.signOutAll(BACKGROUND_CONTEXT);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
      setConfirm(false);
    }
  }
  return (
    <>
      {(error || loadError) && (
        <p role="alert" className="px-1 text-sm text-destructive">
          {error || loadError}
        </p>
      )}
      <SettingsGroup
        header="Signed in"
        action={
          <SettingsAddButton
            label="Add a device"
            disabled={!ref}
            onClick={() => nav.push({ kind: "add-device" }, "Add a device")}
          />
        }
        footer="These browsers can access everything in Alex. Tap one to rename it."
      >
        {!devices && !loadError ? (
          <p
            role="status"
            className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground"
          >
            <Spinner /> Loading devices…
          </p>
        ) : (
          devices?.map((device) => (
            <SettingsRow
              key={device.id}
              label={device.label}
              detail={
                device.id === current
                  ? "This device"
                  : `Last used ${timeAgo(device.lastUsed)}`
              }
              onClick={() =>
                nav.push({ kind: "device", id: device.id }, device.label)
              }
              trailing={
                device.id === current ? (
                  <span className="size-9 shrink-0" />
                ) : (
                  <SettingsRowAction
                    label={`Sign out ${device.label}`}
                    icon={<LogOut />}
                    disabled={!ref}
                    onClick={() =>
                      nav.defer(
                        `Signed out ${device.label}`,
                        [key(device.id)],
                        () =>
                          ref?.signOut({ id: device.id }, BACKGROUND_CONTEXT),
                      )
                    }
                  />
                )
              }
            />
          ))
        )}
      </SettingsGroup>
      <SettingsGroup footer="Includes this browser. You’ll need a new owner link from your computer to sign in again.">
        <SettingsRow
          label="Sign out all devices"
          tone="destructive"
          disabled={pending || !ref}
          onClick={() => setConfirm(true)}
        />
      </SettingsGroup>
      <SettingsConfirm
        open={confirm}
        title="Sign out all devices?"
        description="This includes this browser. You’ll need a new owner link from your computer to sign in again."
        action="Sign out all"
        pending={pending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => void signOutAll()}
      />
    </>
  );
}

/** One device: its name, when it was added and used, and signing it out. */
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
  const current = useWatch(ref?.current);
  const device = devices?.find((d) => d.id === id);
  // The draft while editing; undefined shows the saved name.
  const [name, setName] = useState<string>();
  if (!device) return null;
  const shown = name ?? device.label;
  function save() {
    const label = shown.trim();
    if (!ref || !label || label === device?.label) {
      setName(undefined);
      return;
    }
    setError("");
    // Shown at once; the call awaits the devices file, a failure rolls back.
    guessName({ id, label }, () =>
      ref.rename({ id, label }, BACKGROUND_CONTEXT),
    );
    setName(undefined);
  }
  return (
    <>
      {error && (
        <p role="alert" className="px-1 text-sm text-destructive">
          {error}
        </p>
      )}
      <SettingsGroup
        header="Name"
        footer="Choose a name you’ll recognize later."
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
            value={shown}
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
        <SettingsRow
          label="Added"
          value={new Date(device.created).toLocaleDateString()}
        />
        <SettingsRow
          label="Last used"
          value={id === current ? "Now" : timeAgo(device.lastUsed)}
        />
      </SettingsGroup>
      {id !== current && (
        <SettingsGroup>
          <SettingsRow
            label="Sign out this device"
            tone="destructive"
            onClick={() => {
              nav.pop();
              nav.defer(`Signed out ${device.label}`, [key(id)], () =>
                ref?.signOut({ id }, BACKGROUND_CONTEXT),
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
  const [link, setLink] = useState<{ url: string; expires: number }>();
  const [qr, setQr] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [now, setNow] = useState(Date.now);
  const started = useRef(false);
  const remaining = link ? secondsRemaining(link.expires, now) : 0;

  const create = useCallback(async () => {
    if (!ref) return;
    setPending(true);
    setError("");
    try {
      setLink(
        await ref.addLink({ origin: location.origin }, BACKGROUND_CONTEXT),
      );
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }, [ref]);
  // Opening the page asks for a link; the ref survives StrictMode's second run.
  useEffect(() => {
    if (!ref || started.current) return;
    started.current = true;
    void create();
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
  }, [link]);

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
        <p role="alert" className="px-1 text-sm text-destructive">
          {error}
        </p>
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
            <Spinner className="text-black/40" />
          )}
        </div>
        <p className="text-sm tabular-nums text-neutral-500">
          {live ? `Expires in ${countdownText(remaining)}` : "\u00a0"}
        </p>
      </div>
      {live && (
        <SettingsGroup header="One-time sign-in link">
          <SettingsRow
            label={<span className="font-mono text-xs">{link.url}</span>}
            trailing={
              <Button
                variant="secondary"
                size="sm"
                className="mr-1"
                onClick={() => void copy()}
              >
                {copied || "Copy"}
              </Button>
            }
          />
        </SettingsGroup>
      )}
      <SettingsGroup>
        <SettingsRow
          label="Create new link"
          tone="primary"
          disabled={pending || !ref}
          onClick={() => void create()}
          trailing={pending ? <Spinner className="mr-2" /> : undefined}
        />
      </SettingsGroup>
    </>
  );
}
