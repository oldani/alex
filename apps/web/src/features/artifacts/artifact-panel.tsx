import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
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
        No artifacts yet. Ask for a page or a document, and it shows up here.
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
              <span className="min-w-0 flex-1 truncate text-sm">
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

/** The top bar's buttons and title, and the body, of one artifact beside the chat or full screen. */
function useArtifactView(panel: ArtifactView) {
  const { conversation, find, ready } = useArtifacts();
  const { leave, open, replace } = usePanel();
  const artifact = find(panel.id);
  const version = panel.version ?? artifact?.version;
  const up = parentOf(panel);
  const header = (
    <>
      <Button
        variant="ghost"
        className={iconButton}
        aria-label={panel.full ? "Exit full screen" : "Back"}
        onClick={() => leave(up)}
      >
        {panel.full ? <Minimize2 /> : <ArrowLeft />}
      </Button>
      <h2
        className="min-w-0 flex-1 truncate text-left text-sm font-medium"
        title={artifact?.title}
      >
        {artifact?.title ?? panel.id}
      </h2>
      {artifact && !artifact.deleted && version !== undefined && (
        <>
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
          {!panel.full && (
            <Button
              variant="ghost"
              className={iconButton}
              aria-label="Full screen"
              title="Full screen"
              onClick={() => open({ ...panel, full: true })}
            >
              <Maximize2 />
            </Button>
          )}
          {artifact.kind === "html" && conversation && (
            <a
              href={frameUrl(conversation, artifact.id, version)}
              target="_blank"
              rel="noreferrer"
              aria-label="Open in new tab"
              title="Open in new tab"
              className={cn(buttonVariants({ variant: "ghost" }), iconButton)}
            >
              <ExternalLink />
            </a>
          )}
        </>
      )}
      <Button
        variant="ghost"
        className={iconButton}
        aria-label="Close"
        onClick={() => leave(null)}
      >
        <X />
      </Button>
    </>
  );
  const body = !ready ? (
    <p className="p-4 text-sm text-muted-foreground">Loading…</p>
  ) : !artifact || artifact.deleted ? (
    <p className="p-4 text-sm text-muted-foreground">
      {artifact ? "Artifact deleted" : "Artifact not found"}
    </p>
  ) : version === undefined || !conversation ? null : artifact.kind ===
    "html" ? (
    <div className="absolute inset-0">
      <ArtifactFrame
        key={version}
        conversation={conversation}
        id={artifact.id}
        version={version}
        title={artifact.title}
        fill
      />
    </div>
  ) : (
    <MarkdownBody
      key={version}
      artifact={{ id: artifact.id, version }}
      className="absolute inset-0 overflow-y-auto px-4 py-3 md:px-6"
    />
  );
  return { header, body, title: artifact?.title ?? panel.id };
}

/** Over the chat and the sidebar, in the same history entry. Escape returns to the panel. */
function FullScreen({ panel }: { panel: ArtifactView }) {
  const { header, body, title } = useArtifactView(panel);
  const { leave } = usePanel();
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => dialog.current?.focus(), []);
  return createPortal(
    <div
      ref={dialog}
      role="dialog"
      aria-modal
      aria-label={title}
      tabIndex={-1}
      className="safe-top safe-bottom fixed inset-0 z-50 flex flex-col bg-background outline-none"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Escape here never reaches the shortcut that stops the run.
        event.preventDefault();
        leave(parentOf(panel));
      }}
    >
      <div className="flex min-h-14 shrink-0 items-center gap-2 border-b px-3">
        {header}
      </div>
      <div className="relative min-h-0 flex-1">{body}</div>
    </div>,
    document.body,
  );
}

function Beside({ panel }: { panel: ArtifactView }) {
  const { header, body } = useArtifactView(panel);
  return (
    <SidePanel label="Artifact" widthKey={WIDTH_KEY} header={header}>
      {body}
    </SidePanel>
  );
}

export default function ArtifactPanel({ panel }: { panel: ArtifactsView }) {
  const { leave } = usePanel();
  if (panel.view === "artifact")
    return panel.full ? <FullScreen panel={panel} /> : <Beside panel={panel} />;
  return (
    <SidePanel
      label="Artifacts"
      widthKey={WIDTH_KEY}
      header={
        <>
          <h2 className="min-w-0 flex-1 truncate ps-2 text-left text-sm font-medium">
            Artifacts
          </h2>
          <Button
            variant="ghost"
            className={iconButton}
            aria-label="Close"
            onClick={() => leave(null)}
          >
            <X />
          </Button>
        </>
      }
    >
      <ArtifactList />
    </SidePanel>
  );
}
