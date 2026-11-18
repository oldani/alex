/** What the server asks of `scripts/supervisor.ts`. */
export type Supervisor = {
  /** Restarts the server; the new one wakes the `resume` conversations' workers. */
  restart(resume: readonly string[]): void;
};

/** Asks the supervisor to restart the server; `undefined` when no supervisor runs it. */
export function supervisor(): Supervisor | undefined {
  const send = process.send?.bind(process);
  if (process.env.ALEX_SUPERVISED !== "1" || !send) return undefined;
  return {
    restart: (resume) => send({ type: "restart", resume: [...resume] }),
  };
}

/** Tells the supervisor, when one runs this server, that the server listens. */
export function reportReady() {
  process.send?.({ type: "ready" });
}
