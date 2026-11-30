import {
  ExternalLink,
  FileCode2,
  FileText,
  Maximize2,
  PanelRight,
} from "@lucide/solid";
import {
  createMemo,
  createSignal,
  Errored,
  Loading,
  onSettled,
  Show,
  useContext,
} from "solid-js";
import { Markdown } from "@/components/conversation/markdown";
import { LayoutContext } from "@/components/layout/layout-context";
import { buttonClass } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { frameUrl } from "@/data/artifacts";
import { errorText } from "@/lib/errors";
import { ConversationContext } from "@/state/conversation";
import type { ArtifactRef } from "@/state/tool-info";
import { ArtifactFrame } from "./artifact-frame";

/** One version's Markdown, read when shown. */
export function MarkdownVersion(props: {
  id: string;
  version: number;
  class?: string;
}) {
  const conversation = useContext(ConversationContext);
  const content = createMemo(() =>
    conversation.artifacts.read(props.id, props.version),
  );
  return (
    <Errored
      fallback={(error) => (
        <p class="p-4 text-sm text-destructive">
          Couldn't load this version. {errorText(error())}
        </p>
      )}
    >
      <Loading
        fallback={<p class="p-4 text-sm text-muted-foreground">Loading…</p>}
      >
        <Markdown text={content().content} class={props.class} />
      </Loading>
    </Errored>
  );
}

/** Whether `element` has come within a screen of the transcript's view; a loaded frame then stays. */
function createSeen() {
  const [seen, setSeen] = createSignal(false);
  let element: HTMLElement | undefined;
  onSettled(() => {
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      {
        root: element.closest("[data-slot=scroll-area-viewport]"),
        rootMargin: "100% 0px",
      },
    );
    observer.observe(element);
    return () => observer.disconnect();
  });
  return { seen, ref: (el: HTMLElement) => (element = el) };
}

/** One version of an artifact in the transcript: the one its call wrote, never a later one. */
export function ArtifactCard(props: { artifact: ArtifactRef }) {
  const conversation = useContext(ConversationContext);
  const layout = useContext(LayoutContext);
  const view = createSeen();
  const deleted = () =>
    conversation.artifacts.list()?.find((a) => a.id === props.artifact.id)
      ?.deleted ?? false;
  return (
    <section
      ref={view.ref}
      aria-label={`${props.artifact.title}, version ${props.artifact.version}`}
      class="my-1 overflow-hidden rounded-3xl border border-border"
    >
      <div class="flex h-10 items-center gap-2 border-b border-border ps-3 pe-1">
        <Show
          when={props.artifact.kind === "html"}
          fallback={<FileText class="shrink-0 text-muted-foreground" />}
        >
          <FileCode2 class="shrink-0 text-muted-foreground" />
        </Show>
        <span class="min-w-0 truncate text-sm font-medium">
          {props.artifact.title}
        </span>
        <span class="font-mono text-xs text-muted-foreground tabular-nums">
          v{props.artifact.version}
        </span>
        <span class="flex-1" />
        <Show when={!deleted()}>
          <IconButton
            label="Open beside the conversation"
            size="sm"
            onClick={() =>
              layout.showAside({
                kind: "artifacts",
                id: props.artifact.id,
                version: props.artifact.version,
              })
            }
          >
            <PanelRight />
          </IconButton>
          <IconButton
            label="Full screen"
            size="sm"
            onClick={() =>
              layout.showAside({
                kind: "artifacts",
                id: props.artifact.id,
                version: props.artifact.version,
                full: true,
              })
            }
          >
            <Maximize2 />
          </IconButton>
          <Show when={props.artifact.kind === "html" && conversation.id()}>
            {(id) => (
              <Tooltip type="label">
                <TooltipTrigger
                  render={(trigger) => (
                    <a
                      {...trigger}
                      href={frameUrl(
                        id(),
                        props.artifact.id,
                        props.artifact.version,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      class={buttonClass({ variant: "icon", size: "sm" })}
                    >
                      <ExternalLink
                        size={16}
                        strokeWidth={2}
                        absoluteStrokeWidth
                      />
                    </a>
                  )}
                />
                <TooltipContent>Open in a new tab</TooltipContent>
              </Tooltip>
            )}
          </Show>
        </Show>
      </div>
      <Show
        when={!deleted()}
        fallback={
          <p class="px-3 py-4 text-sm text-muted-foreground">
            This artifact was deleted.
          </p>
        }
      >
        <Show
          when={props.artifact.kind === "html"}
          fallback={
            <div class="max-h-96 overflow-auto overscroll-contain px-4 py-3">
              <Show when={view.seen()}>
                <MarkdownVersion
                  id={props.artifact.id}
                  version={props.artifact.version}
                  class="text-sm"
                />
              </Show>
            </div>
          }
        >
          <Show
            when={view.seen() && conversation.id()}
            fallback={<div aria-hidden="true" class="h-30" />}
          >
            {(id) => (
              <ArtifactFrame
                conversation={id()}
                id={props.artifact.id}
                version={props.artifact.version}
                title={props.artifact.title}
              />
            )}
          </Show>
        </Show>
      </Show>
    </section>
  );
}
