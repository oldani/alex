import { ChevronRight } from "@lucide/solid";
import {
  action,
  createMemo,
  createOptimisticStore,
  createSignal,
  For,
  Show,
  useContext,
} from "solid-js";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, UnstyledButton, buttonClass } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ViewPage } from "@/components/ui/view-stack";
import type { DeviceInfo } from "@/data/devices";
import { errorText } from "@/lib/errors";
import { age } from "@/lib/time";
import { AppStateContext } from "@/state/app-state";
import { ErrorLine, SettingGroup, SettingRow } from "./row";
import { SettingsStackContext } from "./settings-view";

export function DevicesSettings() {
  const state = useContext(AppStateContext);
  const stack = useContext(SettingsStackContext);
  const devices = state.data.devices;
  const [error, setError] = createSignal("");
  const lastUse = (device: DeviceInfo) =>
    device.id === devices.current()
      ? "This device"
      : age(device.lastUsed, state.now()) === "now"
        ? "Used just now"
        : `Last used ${age(device.lastUsed, state.now())} ago`;
  return (
    <>
      <SettingGroup title="Signed in" description="Tap a device to rename it.">
        <ErrorLine>{error()}</ErrorLine>
        <ul class="flex flex-col">
          <For each={devices.devices() ?? []} keyed={(device) => device.id}>
            {(device) => (
              <li class="flex items-center gap-2 border-t border-border first:border-t-0">
                <UnstyledButton
                  data-device={device().id}
                  onClick={() =>
                    stack.open(
                      { kind: "device", id: device().id },
                      `[data-device="${device().id}"]`,
                    )
                  }
                  class="flex min-w-0 flex-1 cursor-default items-center gap-3 rounded-xl py-3 text-start text-sm outline-none transition-hover hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30"
                >
                  <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span class="truncate">{device().label}</span>
                    <span class="text-xs text-subtle-foreground">
                      {lastUse(device())}
                    </span>
                  </span>
                  <ChevronRight size={12} class="text-muted-foreground" />
                </UnstyledButton>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    devices
                      .signOut(device().id)
                      .catch((failure: unknown) => setError(errorText(failure)))
                  }
                >
                  {`Sign out ${device().label}`}
                </Button>
              </li>
            )}
          </For>
        </ul>
      </SettingGroup>
      <div class="flex flex-wrap gap-2 pt-4">
        <Show when={devices.localOnly() === false}>
          <Button
            size="sm"
            data-add-device=""
            onClick={() =>
              stack.open({ kind: "add-device" }, "[data-add-device]")
            }
          >
            Add a device
          </Button>
        </Show>
        <AlertDialog>
          <AlertDialogTrigger
            class={[
              buttonClass({ variant: "ghost", size: "sm" }),
              "text-destructive",
            ]}
          >
            Sign out everywhere
          </AlertDialogTrigger>
          <AlertDialogContent class="flex flex-col gap-3 text-sm">
            <AlertDialogTitle>Sign out all devices?</AlertDialogTitle>
            <AlertDialogDescription class="text-subtle-foreground">
              Includes this browser. You’ll need a new owner link from your
              computer to sign in again.
            </AlertDialogDescription>
            <div class="mt-2 flex justify-end gap-2">
              <AlertDialogClose
                render={(closeProps) => (
                  <Button {...closeProps} variant="ghost" />
                )}
              >
                Cancel
              </AlertDialogClose>
              <AlertDialogClose
                value="confirm"
                data-agent-confirm="Signs out every device, this browser included"
                action={() => devices.signOutAll()}
                render={(closeProps) => (
                  <Button {...closeProps} variant="primary" />
                )}
              >
                Sign out all
              </AlertDialogClose>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </>
  );
}

/** One device: rename it, or sign it out. */
export function DeviceDetail(props: { id: string }) {
  const state = useContext(AppStateContext);
  const stack = useContext(SettingsStackContext);
  const devices = state.data.devices;
  const [error, setError] = createSignal("");
  const [list, setList] = createOptimisticStore<DeviceInfo[]>(
    () => [...(devices.devices() ?? [])],
    [],
  );
  const device = createMemo(() => list.find((d) => d.id === props.id));
  const [draft, setDraft] = createSignal<string>();
  const rename = action(function* (label: string) {
    setError("");
    setList((all) => {
      const d = all.find((item) => item.id === props.id);
      if (d) d.label = label;
    });
    try {
      yield devices.rename(props.id, label);
    } catch (failure) {
      setError(errorText(failure));
    }
  });
  return (
    <ViewPage title={device()?.label ?? "Device"} mono={false}>
      <div class="flex min-h-0 flex-1 flex-col overflow-auto overscroll-contain px-6 py-4">
        <Show when={device()}>
          {(d) => (
            <>
              <form
                class="flex items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const label = draft()?.trim();
                  setDraft(undefined);
                  if (label && label !== d().label) void rename(label);
                }}
              >
                <Field class="flex min-w-0 flex-1 flex-col gap-1.5">
                  <FieldLabel>Device name</FieldLabel>
                  <Input
                    value={draft() ?? d().label}
                    onValueChange={(value) => setDraft(value)}
                  />
                  <FieldDescription>
                    Choose a name you’ll recognize later.
                  </FieldDescription>
                </Field>
                <Button type="submit">Rename</Button>
              </form>
              <ErrorLine>{error()}</ErrorLine>
              <SettingGroup>
                <SettingRow label="Added">
                  <span class="font-mono text-xs text-subtle-foreground">
                    {new Date(d().created).toLocaleDateString()}
                  </span>
                </SettingRow>
                <SettingRow label="Last used">
                  <span class="font-mono text-xs text-subtle-foreground">
                    {age(d().lastUsed, state.now())}
                  </span>
                </SettingRow>
              </SettingGroup>
              <div class="pt-4">
                <Button
                  size="sm"
                  variant="ghost"
                  class="text-destructive"
                  onClick={async () => {
                    try {
                      await devices.signOut(props.id);
                      stack.back();
                    } catch (failure) {
                      setError(errorText(failure));
                    }
                  }}
                >
                  {`Sign out ${d().label}`}
                </Button>
              </div>
            </>
          )}
        </Show>
      </div>
    </ViewPage>
  );
}
