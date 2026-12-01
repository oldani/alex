import { Match, Switch, useContext } from "solid-js";
import { ActivityPanel } from "@/components/activity/activity-panel";
import { ArtifactsPanel } from "@/components/artifacts/artifacts-panel";
import { ConversationScope } from "@/components/conversation/conversation-scope";
import { ReviewsPanel } from "@/components/reviews/reviews-panel";
import { FolderPanels } from "@/components/side-panel/side-panel";
import { AppStateContext } from "@/state/app-state";
import { isFolderKind, type FolderKind } from "@/state/right-panel";

/**
 * The right column: the folder's Files or Changes, or one of the open conversation's views. A conversation's view
 * falls back to the folder panel used last on `/`, where there is no conversation, and while the routed conversation
 * is still starting.
 */
export function RightPanel(props: {
  /** The routed conversation. */
  conversationId: string | undefined;
  /** It's being created: it has no folder to show yet. */
  starting: boolean;
}) {
  const state = useContext(AppStateContext);
  const kind = () => state.panel.shownKind();
  const folder = (): FolderKind | undefined => {
    const value = kind();
    return isFolderKind(value) ? value : undefined;
  };
  const aside = () => state.panel.aside();
  const activityCall = () => {
    const value = aside();
    return value.kind === "activity" ? value.call : undefined;
  };
  const artifact = () => {
    const value = aside();
    return value.kind === "artifacts" ? value : undefined;
  };
  return (
    <Switch>
      <Match when={folder()}>
        {(shown) => (
          <FolderPanels
            kind={shown()}
            conversationId={props.conversationId}
            starting={props.starting}
          />
        )}
      </Match>
      <Match when={kind() === "activity"}>
        <ConversationScope>
          <ActivityPanel call={activityCall()} />
        </ConversationScope>
      </Match>
      <Match when={kind() === "reviews"}>
        <ConversationScope>
          <ReviewsPanel />
        </ConversationScope>
      </Match>
      <Match when={kind() === "artifacts" && artifact()}>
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
