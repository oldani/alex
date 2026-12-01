import type { JSX } from "@solidjs/web";
import { Show, useContext } from "solid-js";
import { AppStateContext } from "@/state/app-state";
import { ConversationContext } from "@/state/conversation";

/**
 * Renders `children` for the routed conversation, once it exists, with its state in `ConversationContext`. Switching
 * conversations renders them anew, so nothing of one conversation's view carries into the next.
 */
export function ConversationScope(props: {
  children: JSX.Element;
  fallback?: JSX.Element;
}) {
  const state = useContext(AppStateContext);
  return (
    <Show when={state.conversation()} keyed fallback={props.fallback}>
      {(conversation) => (
        <ConversationContext value={conversation}>
          {props.children}
        </ConversationContext>
      )}
    </Show>
  );
}
