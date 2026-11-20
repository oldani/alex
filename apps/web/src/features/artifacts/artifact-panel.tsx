import {
  ArrowLeft,
  ExternalLink,
  FileCode2,
  FileText,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { SidePanel } from "@/components/side-panel";
import { type Panel, parentOf, usePanel } from "@/lib/panel";
import { cn } from "@/lib/utils";
import { ArtifactFrame, frameUrl } from "./artifact-frame";
import { MarkdownBody } from "./artifact-card";
import { useArtifacts } from "./use-artifacts";

export type ArtifactsView = Extract<Panel, { view: "artifacts" | "artifact" }>;
type ArtifactView = Extract<Panel, { view: "artifact" }>;
const WIDTH_KEY = "alex.artifacts.width";
const iconButton = "min-h-11 min-w-11";

/** The conversation's artifacts, newest first. */
function ArtifactList() {
  const { shown, ready } = useArtifacts();
  const { open } = usePanel();
  if (!ready)
    return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  if (!shown.length)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        No artifacts yet. Ask for a page, and it shows up here.
      </p>
    );
  return (
    <ul className="absolute inset-0 overflow-y-auto p-2">
      {shown.map((artifact) => {
        const Icon = artifact.kind === "html" ? FileCode2 : FileText;
        return (
          <li key={artifact.id}>
            <button
              type="button"
              className="flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
              onClick={() => open({ view: "artifact", id: artifact.id })}
            >
              <Icon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-base">
                {artifact.title}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                v{artifact.version}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * One artifact, beside the chat or full screen. Both are the same tree: switching between them only restyles the
 * panel, so the page in the frame keeps what the owner did in it.
 */
function ArtifactViewer({ panel }: { panel: ArtifactView }) {
  const { conversation, find, ready } = useArtifacts();
  const { leave, open, replace } = usePanel();
  const artifact = find(panel.id);
  const version = panel.version ?? artifact?.version;
  const full = panel.full === true;
  const { full: _full, ...beside } = panel;
  const exitFull = () => leave(beside);
  const shown = artifact && !artifact.deleted && version !== undefined;
  return (
    <SidePanel
      label={artifact?.title ?? "Artifact"}
      widthKey={WIDTH_KEY}
      full={full}
      onEscape={exitFull}
      header={
        <>
          {!full && (
            <Button
              variant="ghost"
              className={iconButton}
              aria-label="Back"
              onClick={() => leave(parentOf(panel))}
            >
              <ArrowLeft className="size-4.5" />
            </Button>
          )}
          <h2
            className="min-w-0 flex-1 truncate ps-1 text-left text-base font-medium"
            title={artifact?.title}
          >
            {artifact?.title ?? panel.id}
          </h2>
          {shown && (
            <select
              aria-label="Version"
              title={`Version ${version} of ${artifact.version}`}
              className="h-9 shrink-0 rounded-md border bg-background px-2 text-sm tabular-nums"
              value={version}
              onChange={(event) => {
                const next = Number(event.target.value);
                const { version: _shown, ...latest } = panel;
                // The latest stays unpinned, so a new version shows when it lands.
                replace(
                  next === artifact.version
                    ? latest
                    : { ...latest, version: next },
                );
              }}
            >
              {Array.from(
                { length: artifact.version },
                (_, i) => artifact.version - i,
              ).map((n) => (
                <option key={n} value={n}>
                  v{n}
                </option>
              ))}
            </select>
          )}
          {shown && (
            // One button in one place for both, so focus returns to it after full screen.
            <Button
              variant="ghost"
              className={iconButton}
              aria-label={full ? "Exit full screen" : "Full screen"}
              title={full ? "Exit full screen" : "Full screen"}
              onClick={() =>
                full ? exitFull() : open({ ...panel, full: true })
              }
            >
              {full ? (
                <Minimize2 className="size-4.5" />
              ) : (
                <Maximize2 className="size-4.5" />
              )}
            </Button>
          )}
          {shown && artifact.kind === "html" && conversation && (
            <a
              href={frameUrl(conversation, artifact.id, version)}
              target="_blank"
              rel="noreferrer"
              aria-label="Open in new tab"
              title="Open in new tab"
              className={cn(buttonVariants({ variant: "ghost" }), iconButton)}
            >
              <ExternalLink className="size-4.5" />
            </a>
          )}
          <Button
            variant="ghost"
            className={iconButton}
            aria-label="Close"
            onClick={() => leave(null)}
          >
            <X className="size-4.5" />
          </Button>
        </>
      }
    >
      {!ready ? (
        <p className="p-4 text-sm text-muted-foreground">Loading…</p>
      ) : !shown || !conversation ? (
        <p className="p-4 text-sm text-muted-foreground">
          {artifact ? "Artifact deleted" : "Artifact not found"}
        </p>
      ) : artifact.kind === "html" ? (
        <div className="absolute inset-0">
          <ArtifactFrame
            key={version}
            conversation={conversation}
            id={artifact.id}
            version={version}
            title={artifact.title}
            fill
            {...(full ? { onEscape: exitFull } : {})}
          />
        </div>
      ) : (
        <MarkdownBody
          key={version}
          artifact={{ id: artifact.id, version }}
          className="absolute inset-0 overflow-y-auto px-4 py-3 md:px-6"
        />
      )}
    </SidePanel>
  );
}

export default function ArtifactPanel({ panel }: { panel: ArtifactsView }) {
  const { leave } = usePanel();
  if (panel.view === "artifact") return <ArtifactViewer panel={panel} />;
  return (
    <SidePanel
      label="Artifacts"
      widthKey={WIDTH_KEY}
      header={
        <>
          <h2 className="min-w-0 flex-1 truncate ps-2 text-left text-base font-medium">
            Artifacts
          </h2>
          <Button
            variant="ghost"
            className={iconButton}
            aria-label="Close"
            onClick={() => leave(null)}
          >
            <X className="size-4.5" />
          </Button>
        </>
      }
    >
      <ArtifactList />
    </SidePanel>
  );
}
