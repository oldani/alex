import { Match, Switch, useContext } from "solid-js";
import { ActivityPanel } from "@/components/activity/activity-panel";
import { ArtifactsPanel } from "@/components/artifacts/artifacts-panel";
import { ConversationScope } from "@/components/conversation/conversation-scope";
import { ReviewsPanel } from "@/components/reviews/reviews-panel";
import { SidePanel } from "@/components/side-panel/side-panel";
import { AppStateContext } from "@/state/app-state";

/**
 * The right column: files and changes, or one of the open conversation's views. A conversation's view falls back to
 * files and changes on `/`, where there is no conversation, and while the routed conversation is still starting.
 */
export function RightPanel(props: {
  /** The routed conversation. */
  conversationId: string | undefined;
  /** It's being created: it has no folder to show yet. */
  starting: boolean;
}) {
  const state = useContext(AppStateContext);
  const aside = () =>
    props.conversationId && !props.starting ? state.panel.aside() : undefined;
  const activityCall = () => {
    const value = aside();
    return value?.kind === "activity" ? value.call : undefined;
  };
  const reviews = () => {
    const value = aside();
    return value?.kind === "reviews" ? value : undefined;
  };
  /** A `/review` prefill, only in the conversation it was typed in. */
  const request = () => {
    const value = reviews()?.request;
    return value && value.conversation === props.conversationId
      ? value
      : undefined;
  };
  const artifact = () => {
    const value = aside();
    return value?.kind === "artifacts" ? value : undefined;
  };
  return (
    <Switch
      fallback={
        <SidePanel
          conversationId={props.conversationId}
          starting={props.starting}
        />
      }
    >
      <Match when={aside()?.kind === "activity"}>
        <ConversationScope>
          <ActivityPanel call={activityCall()} />
        </ConversationScope>
      </Match>
      <Match when={reviews()}>
        <ConversationScope>
          <ReviewsPanel request={request()} />
        </ConversationScope>
      </Match>
      <Match when={artifact()}>
        <ConversationScope>
          <ArtifactsPanel
            id={artifact()?.id}
            version={artifact()?.version}
            full={!!artifact()?.full}
          />
        </ConversationScope>
      </Match>
    </Switch>
  );
}
