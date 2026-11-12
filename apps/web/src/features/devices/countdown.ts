export const secondsRemaining = (expires: number, now: number) =>
  Math.max(0, Math.ceil((expires - now) / 1000));
export const countdownText = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
