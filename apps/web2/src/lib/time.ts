import { createSignal, onSettled } from "solid-js";

const MINUTE = 60_000;

/** A short relative age: "now", "4m", "3h", "2d" or "1w". */
export function age(time: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - time) / MINUTE);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

/** The time, ticking once a minute while the owner lives: one shared clock for every age on the page. */
export function createClock() {
  const [now, setNow] = createSignal(Date.now());
  onSettled(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE);
    return () => clearInterval(timer);
  });
  return now;
}
