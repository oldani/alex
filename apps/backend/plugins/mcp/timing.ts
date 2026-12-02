// How long MCP waits. Tests replace this file in their copy of the plugins to shorten them.

/** How long a worker's view outlives its last reference: a worker reconnecting keeps its servers. */
export const VIEW_LINGER_MS = 30_000;
/** Reconnects: 1 s doubling to 60 s, from 1 s again after a connection that was up for a minute. */
export const RECONNECT = { firstMs: 1000, maxMs: 60_000, stableMs: 60_000 };
/** How long a sign-in waits for its browser step. */
export const SIGN_IN_TIMEOUT_MS = 10 * 60_000;
/** How long a message waits for its conversation's servers to list their tools for the first time. */
export const FIRST_LIST_WAIT_MS = 15_000;
