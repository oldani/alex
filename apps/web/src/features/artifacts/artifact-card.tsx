// Adapted from pi/apps/p2/plugins/artifacts/inline-size.ts (MIT): cards remember their frames' heights.
import { useEffect, useState } from "react";
import { ExternalLink, Maximize2, PanelRight } from "lucide-react";
import {
  bool,
  compile,
  int,
  obj,
  oneOf,
  opt,
  str,
  type Static,
} from "@earendil-works/pi-schema";
import { Button, buttonVariants } from "@/components/ui/button";
import { usePanel } from "@/lib/panel";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/markdown";
import { ArtifactFrame, frameUrl } from "./artifact-frame";
import { useArtifactContent, useArtifacts } from "./use-artifacts";

const artifactRef = obj({
  id: str(),
  kind: oneOf(["html", "md"]),
  title: str(),
  version: int({ minimum: 1 }),
  deleted: opt(bool()),
});
export type ArtifactRef = Static<typeof artifactRef>;
const details = compile(obj({ artifact: artifactRef }, { open: true }));
/** The artifact a tool result's `details` name, if any. */
export const artifactOf = (value: unknown): ArtifactRef | undefined =>
  details.check(value) ? value.artifact : undefined;

/** The last height each card's frame reported, so a card scrolled back into view keeps its size. */
const heights = new Map<string, number>();
const MIN_HEIGHT = 120;

/** Whether `element` is within one viewport of the transcript's visible area. */
function useNearView(element: HTMLElement | null) {
  const [near, setNear] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => setNear(entries.some((entry) => entry.isIntersecting)),
      {
        root: element.closest('[data-slot="message-scroller-viewport"]'),
        rootMargin: "100% 0px",
      },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return near;
}

function HtmlBody({ artifact }: { artifact: ArtifactRef }) {
  const { conversation } = useArtifacts();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const near = useNearView(box);
  const key = `${conversation}\0${artifact.id}\0${artifact.version}`;
  const remembered = heights.get(key);
  return (
    <div ref={setBox}>
      {near && conversation ? (
        <ArtifactFrame
          conversation={conversation}
          id={artifact.id}
          version={artifact.version}
          title={artifact.title}
          initialHeight={remembered}
          onHeight={(height) => heights.set(key, height)}
        />
      ) : (
        <div
          aria-hidden
          className="max-h-[70vh]"
          style={{ height: Math.max(MIN_HEIGHT, remembered ?? MIN_HEIGHT) }}
        />
      )}
    </div>
  );
}

export function MarkdownBody({
  artifact,
  className,
}: {
  artifact: Pick<ArtifactRef, "id" | "version">;
  className?: string;
}) {
  const content = useArtifactContent(artifact.id, artifact.version);
  return (
    <div className={className}>
      {content?.error ? (
        <p className="text-sm text-destructive">
          Couldn't load this version: {content.error}
        </p>
      ) : content?.content === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <Markdown text={content.content} />
      )}
    </div>
  );
}

/** One version of an artifact in the transcript: the version its call wrote, never a later one. */
export function ArtifactCard({ artifact }: { artifact: ArtifactRef }) {
  const { conversation, find } = useArtifacts();
  const { open } = usePanel();
  const deleted = find(artifact.id)?.deleted ?? false;
  const view = {
    view: "artifact",
    id: artifact.id,
    version: artifact.version,
  } as const;
  return (
    <section
      aria-label={`${artifact.title}, version ${artifact.version}`}
      className="overflow-hidden rounded-lg border bg-card"
    >
      {deleted ? (
        <p className="p-3 text-sm text-muted-foreground">Artifact deleted</p>
      ) : artifact.kind === "html" ? (
        <HtmlBody artifact={artifact} />
      ) : (
        <MarkdownBody
          artifact={artifact}
          className="max-h-[70vh] overflow-y-auto px-4 py-3"
        />
      )}
      {!deleted && conversation && (
        <div className="flex justify-end gap-1 border-t px-1 py-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            className="max-md:size-11"
            aria-label="Open beside the chat"
            title="Open beside the chat"
            onClick={() => open(view)}
          >
            <PanelRight />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="max-md:size-11"
            aria-label="Full screen"
            title="Full screen"
            onClick={() => open({ ...view, full: true })}
          >
            <Maximize2 />
          </Button>
          {artifact.kind === "html" && (
            <a
              href={frameUrl(conversation, artifact.id, artifact.version)}
              target="_blank"
              rel="noreferrer"
              aria-label="Open in new tab"
              title="Open in new tab"
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon-sm" }),
                "max-md:size-11",
              )}
            >
              <ExternalLink />
            </a>
          )}
        </div>
      )}
    </section>
  );
}
