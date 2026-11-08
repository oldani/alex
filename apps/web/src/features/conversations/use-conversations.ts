import { useEffect, useState } from "react";
import type { ConversationSummary } from "@alex/protocol";
import { socketClient } from "@/lib/socket";
import { summariesValidator } from "./schemas";
const empty: ConversationSummary[] = [];
export function useConversations() {
  const [rows, setRows] = useState<ConversationSummary[]>();
  const [error, setError] = useState("");
  useEffect(
    () =>
      socketClient.subscribe(
        { kind: "conversations" },
        {
          message(message) {
            if (message.t === "value") {
              if (!summariesValidator.check(message.value))
                throw new Error("Invalid conversation list");
              setRows(message.value);
              setError("");
            } else if (message.t === "error") setError(message.error.message);
          },
        },
      ),
    [],
  );
  return { conversations: rows ?? empty, loaded: rows !== undefined, error };
}
