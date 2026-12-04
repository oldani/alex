import type { ProviderUsage, UsageWindow } from "@plugins/providers/contract";
import { createEffect, createSignal, For, Match, Switch } from "solid-js";
import type { ProvidersData } from "@/data/models";
import { SettingGroup, SettingRow } from "./row";

const percent = new Intl.NumberFormat(undefined, {
  style: "percent",
  maximumFractionDigits: 1,
});
const date = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long" });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function resetLabel(at: number, now: number) {
  const minutes = Math.ceil((at - now) / 60_000);
  if (minutes <= 0) return "Reset time passed";
  if (minutes < 60) return `Resets in ${minutes}m`;
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder
      ? `Resets in ${hours}h ${remainder}m`
      : `Resets in ${hours}h`;
  }
  return `Resets ${weekday.format(at)} at ${time.format(at)}`;
}

/** The connected account's usage limits, read once a minute while the page is visible. Nothing shows for a connection that doesn't report usage. */
export function UsageLimits(props: {
  providers: ProvidersData;
  provider: string;
}) {
  const [latest, setLatest] = createSignal<{
    for: string;
    usage: ProviderUsage;
    now: number;
  }>();
  // Don't show the previous provider's result while the next one loads.
  const result = () => {
    const value = latest();
    return value?.for === props.provider ? value : undefined;
  };
  createEffect(
    () => props.provider,
    (provider) => {
      const lifetime = new AbortController();
      let checking = false;
      async function refresh() {
        if (checking || document.visibilityState === "hidden") return;
        checking = true;
        const signal = AbortSignal.any([
          lifetime.signal,
          AbortSignal.timeout(12_000),
        ]);
        const usage = await props.providers
          .usage(provider, signal)
          .catch((): ProviderUsage => ({ status: "unavailable" }));
        checking = false;
        if (!lifetime.signal.aborted)
          setLatest({
            for: provider,
            usage,
            now: Date.now(),
          });
      }
      void refresh();
      const timer = setInterval(refresh, 60_000);
      document.addEventListener("visibilitychange", refresh);
      return () => {
        lifetime.abort();
        clearInterval(timer);
        document.removeEventListener("visibilitychange", refresh);
      };
    },
  );
  const windows = () => {
    const usage = result()?.usage;
    return usage?.status === "available" ? usage.windows : [];
  };
  return (
    <Switch>
      <Match when={result()?.usage.status === "unavailable"}>
        <SettingGroup title="Usage limits">
          <p class="py-2.5 text-sm text-muted-foreground">
            Usage limits unavailable. Alex tries again every minute.
          </p>
        </SettingGroup>
      </Match>
      <Match when={windows().length > 0}>
        <SettingGroup title="Usage limits">
          <For each={windows()} keyed={(w) => w.kind}>
            {(window) => (
              <LimitRow window={window()} now={result()?.now ?? 0} />
            )}
          </For>
        </SettingGroup>
      </Match>
    </Switch>
  );
}

function LimitRow(props: { window: UsageWindow; now: number }) {
  const label = () =>
    props.window.kind === "five_hour" ? "5-hour limit" : "Weekly limit";
  const remaining = () =>
    `${percent.format(props.window.percentLeft / 100)} left`;
  return (
    <SettingRow
      label={label()}
      description={
        props.window.resetsAt !== undefined && (
          <time
            datetime={new Date(props.window.resetsAt).toISOString()}
            title={date.format(props.window.resetsAt)}
          >
            {resetLabel(props.window.resetsAt, props.now)}
          </time>
        )
      }
    >
      <div
        role="progressbar"
        aria-label={label()}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={props.window.percentLeft}
        aria-valuetext={remaining()}
        class="h-1.5 w-20 overflow-hidden rounded-full bg-muted"
      >
        <div
          class="h-full rounded-full bg-primary"
          style={{ width: `${props.window.percentLeft}%` }}
        />
      </div>
      <span class="w-16 text-end text-muted-foreground tabular-nums">
        {remaining()}
      </span>
    </SettingRow>
  );
}
