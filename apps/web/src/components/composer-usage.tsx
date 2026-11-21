import { useEffect, useState } from "react";
import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
import {
  Providers,
  type ModelUsage,
  type UsageWindow,
} from "@plugins/providers/contract";
import type { ModelSelection } from "@plugins/settings/contract";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { useContract } from "@/lib/chord";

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
  if (minutes <= 0) return "reset time passed";
  if (minutes < 60) return `resets in ${minutes}m`;
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder
      ? `resets in ${hours}h ${remainder}m`
      : `resets in ${hours}h`;
  }
  return `resets ${weekday.format(at)} at ${time.format(at)}`;
}

export function ComposerUsage({ model }: { model: ModelSelection | null }) {
  // Don't show the previous model's result while the next one loads.
  return (
    model && (
      <UsageReadout
        key={JSON.stringify([model.provider, model.modelId])}
        model={model}
      />
    )
  );
}

function UsageReadout({
  model: { provider, modelId },
}: {
  model: ModelSelection;
}) {
  const { ref } = useContract(Providers, {});
  const [result, setResult] = useState<{ usage: ModelUsage; now: number }>();

  useEffect(() => {
    if (!ref) return;
    const lifetime = new AbortController();
    let checking = false;
    async function refresh() {
      if (!ref || checking || document.visibilityState === "hidden") return;
      checking = true;
      const signal = AbortSignal.any([
        lifetime.signal,
        AbortSignal.timeout(12_000),
      ]);
      const ctx = withAbortSignal(signal, BACKGROUND_CONTEXT);
      try {
        const usage = await ref.usage({ provider, modelId }, ctx);
        if (!lifetime.signal.aborted) setResult({ usage, now: Date.now() });
      } catch {
        if (!lifetime.signal.aborted)
          setResult({ usage: { status: "unavailable" }, now: Date.now() });
      } finally {
        checking = false;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      lifetime.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [ref, provider, modelId]);

  if (!result || result.usage.status === "unsupported") return null;
  if (result.usage.status === "unavailable")
    return (
      <p className="text-sm text-muted-foreground">Usage limits unavailable</p>
    );

  const { windows } = result.usage;
  if (windows.length === 0) return null;
  const hourly = windows.find(({ kind }) => kind === "five_hour");
  const remaining = hourly
    ? `${percent.format(hourly.percentLeft / 100)} left`
    : null;

  return (
    <div>
      <Popover>
        <PopoverTrigger
          render={<Button type="button" variant="ghost" size="sm" />}
          aria-label={
            remaining ? `5-hour limit: ${remaining}. Usage details` : undefined
          }
          className="text-muted-foreground tabular-nums"
        >
          {hourly && (
            <progress
              aria-hidden="true"
              max={100}
              value={hourly.percentLeft}
              className="h-1 w-16"
            />
          )}
          {remaining ?? "Usage details"}
        </PopoverTrigger>
        <PopoverContent side="top" align="start">
          <PopoverTitle>Usage limits</PopoverTitle>
          {windows.map((window) => (
            <UsageLimit key={window.kind} window={window} now={result.now} />
          ))}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function UsageLimit({
  window: { kind, percentLeft, resetsAt },
  now,
}: {
  window: UsageWindow;
  now: number;
}) {
  const label = kind === "five_hour" ? "5h" : "Weekly";
  const remaining = `${percent.format(percentLeft / 100)} left`;
  return (
    <div className="flex items-center gap-2 tabular-nums">
      <Progress
        aria-label={`${label} usage limit`}
        aria-valuetext={remaining}
        value={percentLeft}
        className="w-16 shrink-0"
      />
      <span>
        {label}: {remaining}
        {resetsAt !== undefined && (
          <>
            {" "}
            ·{" "}
            <time
              dateTime={new Date(resetsAt).toISOString()}
              title={date.format(resetsAt)}
            >
              {resetLabel(resetsAt, now)}
            </time>
          </>
        )}
      </span>
    </div>
  );
}
