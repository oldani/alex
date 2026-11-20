import { useEffect, useState } from "react";
import { ExternalLink, Maximize2, PanelRight } from "lucide-react";
import { compile } from "@earendil-works/pi-schema";
import {
  artifactDetails,
  type ArtifactDetails,
} from "@plugins/artifacts/contract";
import { Button, buttonVariants } from "@/components/ui/button";
import { usePanel } from "@/lib/panel";
import { cn } from "@/lib/utils";
import { Markdown } from "@/components/markdown";
import { ArtifactFrame, frameUrl } from "./artifact-frame";
import { useArtifactContent, useArtifacts } from "./use-artifacts";

export type ArtifactRef = ArtifactDetails["artifact"];
const details = compile(artifactDetails);
/** The artifact a tool result's `details` name, if any. */
export const artifactOf = (value: unknown): ArtifactRef | undefined =>
  details.check(value) ? value.artifact : undefined;

/**
 * Whether `element` has come within one viewport of the transcript's visible area. It stays true: a frame, once
 * loaded, keeps its page and what the owner did in it while it scrolls out of view.
 */
function useSeen(element: HTMLElement | null) {
  const [seen, setSeen] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (seen || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      {
        root: element.closest('[data-slot="message-scroller-viewport"]'),
        rootMargin: "100% 0px",
      },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, seen]);
  return seen;
}

function HtmlBody({ artifact }: { artifact: ArtifactRef }) {
  const { conversation } = useArtifacts();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const seen = useSeen(box);
  return (
    <div ref={setBox}>
      {seen && conversation ? (
        <ArtifactFrame
          conversation={conversation}
          id={artifact.id}
          version={artifact.version}
          title={artifact.title}
        />
      ) : (
        <div aria-hidden className="h-30" />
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
            <PanelRight className="size-4.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="max-md:size-11"
            aria-label="Full screen"
            title="Full screen"
            onClick={() => open({ ...view, full: true })}
          >
            <Maximize2 className="size-4.5" />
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
              <ExternalLink className="size-4.5" />
            </a>
          )}
        </div>
      )}
    </section>
  );
}
