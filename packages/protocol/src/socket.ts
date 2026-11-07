import type { Op } from "@earendil-works/chord/delta";
import type { ApiError } from "./errors.js";
export type Topic =
  | { kind: "conversation"; conversationId: string; from?: string }
  | { kind: "conversations" }
  | { kind: "providers" }
  | { kind: "projects" }
  | { kind: "login"; loginId: string };
export type ClientMessage =
  | { t: "sub"; id: string; topic: Topic }
  | { t: "unsub"; id: string }
  | { t: "ping" };
export type ServerMessage =
  | { t: "value"; id: string; value: unknown }
  | { t: "ops"; id: string; ops: Op[] }
  | {
      t: "end";
      id: string;
      reason: "stopped" | "ended" | "slow" | "failed";
      message?: string;
    }
  | { t: "error"; id: string; error: ApiError }
  | { t: "pong" };
