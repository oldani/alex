import { AppStateContext } from "@/state/app-state";
import {
  ChevronDown,
  ExternalLink,
  FileCode2,
  FileText,
  Maximize2,
  Minimize2,
  Shapes,
  X,
} from "@lucide/solid";
import { createMemo, For, Show, useContext } from "solid-js";
import { Badge } from "@/components/ui/badge";
import { buttonClass, UnstyledButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import {
  Menu,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/menu";
import { Spinner } from "@/components/ui/spinner";
import {
  createViewStack,
  ViewPage,
  ViewStack,
} from "@/components/ui/view-stack";
import { frameUrl } from "@/data/artifacts";
import { ConversationContext } from "@/state/conversation";
import { MarkdownVersion } from "./artifact-card";
import { ArtifactFrame } from "./artifact-frame";

/** The conversation's artifacts, newest first, with one stacked over the list. */
export function ArtifactsPanel(props: {
  id: string | undefined;
  version: number | undefined;
  full: boolean;
}) {
  const conversation = useContext(ConversationContext);
  const { panel: rightPanel } = useContext(AppStateContext);
  const shown = createMemo(() =>
    (conversation.artifacts.list() ?? []).filter((a) => !a.deleted),
  );
  const opener = (id: string) => `[data-artifact="${id}"]`;
  // The artifact shown lives in the right column's state, so a reload or Back shows it again.
  const stack = createViewStack<string>({
    views: {
      get: () => (props.id ? [props.id] : []),
      set: (views) => {
        const id = views.at(-1);
        rightPanel.replace({ kind: "artifacts", ...(id ? { id } : {}) });
      },
    },
    opener,
  });
  return (
    <ViewStack
      stack={stack}
      class="flex-1"
      onClose={() => rightPanel.close()}
      closeLabel="Close artifacts"
      root={
        <>
          <div class="flex h-12 shrink-0 items-center gap-2 border-b border-border ps-4 pe-3">
            <h2 class="text-sm font-medium text-foreground">Artifacts</h2>
            <Show when={shown().length}>
              <Badge>{shown().length}</Badge>
            </Show>
            <span class="flex-1" />
            <IconButton
              label="Close artifacts"
              size="sm"
              onClick={() => rightPanel.close()}
            >
              <X />
            </IconButton>
          </div>
          <div
            data-view-scroll=""
            class="min-h-0 flex-1 overflow-auto overscroll-contain p-2"
          >
            <Show
              when={conversation.artifacts.list()}
              fallback={
                <p role="status" class="flex justify-center p-6">
                  <Spinner />
                </p>
              }
            >
              <ul class="flex flex-col gap-px">
                <For
                  each={shown()}
                  keyed={(artifact) => artifact.id}
                  fallback={
                    <EmptyState
                      icon={<Shapes />}
                      title="No artifacts yet"
                      description="Pages and documents Alex writes for you show here."
                    />
                  }
                >
                  {(artifact) => (
                    <li>
                      <UnstyledButton
                        data-artifact={artifact().id}
                        onClick={() =>
                          stack.open(artifact().id, opener(artifact().id))
                        }
                        class="flex h-8 w-full cursor-default items-center gap-2 rounded-xl px-2 text-start text-sm outline-none transition-hover hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/30 pointer-coarse:min-h-11"
                      >
                        <Show
                          when={artifact().kind === "html"}
                          fallback={
                            <FileText class="shrink-0 text-muted-foreground" />
                          }
                        >
                          <FileCode2 class="shrink-0 text-muted-foreground" />
                        </Show>
                        <span class="min-w-0 flex-1 truncate">
                          {artifact().title}
                        </span>
                        <span class="font-mono text-xs text-muted-foreground tabular-nums">
                          v{artifact().version}
                        </span>
                      </UnstyledButton>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </div>
        </>
      }
    >
      {(id) => (
        <Viewer
          id={id}
          version={id === props.id ? props.version : undefined}
          full={id === props.id && props.full}
        />
      )}
    </ViewStack>
  );
}

/**
 * One artifact, beside the conversation or full screen. Both are the same tree, so switching keeps what the owner did
 * in its page; Esc in full screen goes back beside the conversation.
 */
function Viewer(props: {
  id: string;
  version: number | undefined;
  full: boolean;
}) {
  const conversation = useContext(ConversationContext);
  const { panel: rightPanel } = useContext(AppStateContext);
  const artifact = createMemo(() =>
    conversation.artifacts.list()?.find((a) => a.id === props.id),
  );
  /** A picked version stays; without one, the latest shows and follows new ones. */
  const version = () => props.version ?? artifact()?.version;
  const pinned = () =>
    props.version === undefined ? {} : { version: props.version };
  const toggleFull = () =>
    rightPanel.show({
      kind: "artifacts",
      id: props.id,
      ...pinned(),
      ...(props.full ? {} : { full: true }),
    });
  const versions = () =>
    Array.from({ length: artifact()?.version ?? 0 }, (_, i) =>
      String((artifact()?.version ?? 0) - i),
    );
  return (
    <div
      class="contents"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !props.full || event.defaultPrevented)
          return;
        // Before the stack's Back and the app's shortcuts see it.
        event.preventDefault();
        event.stopPropagation();
        toggleFull();
      }}
    >
      <ViewPage
        mono={false}
        back={!props.full}
        title={artifact()?.title ?? "Artifact"}
        actions={
          <Show when={artifact() && !artifact()?.deleted && version()}>
            <Menu>
              <MenuTrigger
                aria-label={`Version ${version()} of ${artifact()?.version}`}
                class={[
                  buttonClass({
                    variant: "ghost",
                    size: "sm",
                    iconSide: "end",
                  }),
                  "font-mono text-xs",
                ]}
              >
                v{version()}
                <ChevronDown size={12} strokeWidth={2} absoluteStrokeWidth />
              </MenuTrigger>
              <MenuContent align="end" class="max-h-72">
                <MenuRadioGroup
                  value={String(version())}
                  onValueChange={(next) => {
                    const picked = Number(next);
                    rightPanel.show({
                      kind: "artifacts",
                      id: props.id,
                      ...(picked === artifact()?.version
                        ? {}
                        : { version: picked }),
                      ...(props.full ? { full: true } : {}),
                    });
                  }}
                >
                  <For each={versions()}>
                    {(value) => (
                      <MenuRadioItem value={value} class="font-mono text-xs">
                        <span class="flex-1">v{value}</span>
                        <MenuItemIndicator>✓</MenuItemIndicator>
                      </MenuRadioItem>
                    )}
                  </For>
                </MenuRadioGroup>
              </MenuContent>
            </Menu>
            {/* One button in one place for both, so focus stays on it. */}
            <IconButton
              label={props.full ? "Exit full screen" : "Full screen"}
              size="sm"
              onClick={toggleFull}
            >
              <Show when={props.full} fallback={<Maximize2 />}>
                <Minimize2 />
              </Show>
            </IconButton>
            <Show when={artifact()?.kind === "html" && conversation.id}>
              {(id) => (
                <a
                  href={frameUrl(id(), props.id, version() ?? 1)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open in a new tab"
                  title="Open in a new tab"
                  class={buttonClass({ variant: "icon", size: "sm" })}
                >
                  <ExternalLink size={16} strokeWidth={2} absoluteStrokeWidth />
                </a>
              )}
            </Show>
          </Show>
        }
      >
        <Show
          when={artifact() && !artifact()?.deleted && version()}
          fallback={
            <p class="p-4 text-sm text-muted-foreground">
              {artifact()
                ? "This artifact was deleted."
                : "Artifact not found."}
            </p>
          }
        >
          {(shown) => (
            <Show
              when={artifact()?.kind === "html" && conversation.id}
              fallback={
                <div
                  data-view-scroll=""
                  class="min-h-0 flex-1 overflow-auto overscroll-contain px-4 py-3"
                >
                  <MarkdownVersion
                    id={props.id}
                    version={shown()}
                    class="text-sm"
                  />
                </div>
              }
            >
              {(id) => (
                <div class="min-h-0 flex-1">
                  <ArtifactFrame
                    conversation={id()}
                    id={props.id}
                    version={shown()}
                    title={artifact()?.title ?? ""}
                    fill
                    onEscape={() =>
                      props.full ? toggleFull() : rightPanel.close()
                    }
                  />
                </div>
              )}
            </Show>
          )}
        </Show>
      </ViewPage>
    </div>
  );
}
