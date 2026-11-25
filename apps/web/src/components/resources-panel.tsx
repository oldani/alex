import type { ResourceSummary as Resources } from "@plugins/resources/contract";
import type { ResourcesState } from "@/features/composer/use-resources";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";

const basename = (path: string) => path.split("/").at(-1) ?? path;
const parent = (path: string) => path.split("/").at(-2) ?? "";

/** Context file names, disambiguated by their folder when several share one. */
function contextLabels(files: Resources["contextFiles"]) {
  const counts = new Map<string, number>();
  for (const file of files)
    counts.set(basename(file.path), (counts.get(basename(file.path)) ?? 0) + 1);
  return files.map((file) => {
    const name = basename(file.path);
    if (file.scope === "global") return `${name} (global)`;
    return (counts.get(name) ?? 0) > 1 ? `${parent(file.path)}/${name}` : name;
  });
}

function Section({
  title,
  summary,
  children,
  tone = "default",
}: {
  title: string;
  summary: string;
  children: React.ReactNode;
  tone?: "default" | "warning";
}) {
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceTitle
              className={tone === "warning" ? "text-destructive" : undefined}
            >
              [{title}]{" "}
              <span className="font-normal text-muted-foreground">
                {summary}
              </span>
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <ul className="flex flex-col gap-1 py-1 text-xs">{children}</ul>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

/**
 * What the conversation loads, shown at its start like pi's startup header: one collapsed line per kind, expanding
 * to paths and descriptions, then anything that failed to load. Resolved when shown, so edits appear on the next
 * load (composer focus refreshes it).
 */
export function ResourcesPanel({ state }: { state: ResourcesState }) {
  const { resources, error } = state;
  if (!resources)
    return error ? (
      <p role="status" className="text-xs text-muted-foreground">
        Unable to load resources: {error}
      </p>
    ) : null;
  const { contextFiles, skills, templates, diagnostics } = resources;
  if (
    contextFiles.length +
      skills.length +
      templates.length +
      diagnostics.length ===
    0
  )
    return null;
  return (
    <section
      aria-label="Loaded resources"
      className="flex flex-col gap-1 text-muted-foreground"
    >
      {contextFiles.length > 0 && (
        <Section
          title="Context"
          summary={contextLabels(contextFiles).join(", ")}
        >
          {contextFiles.map((file) => (
            <li
              key={file.path}
              className="truncate font-mono"
              title={file.path}
            >
              {file.displayPath}{" "}
              <span className="font-sans">
                · {file.scope} · {file.bytes.toLocaleString()} bytes
              </span>
            </li>
          ))}
        </Section>
      )}
      {skills.length > 0 && (
        <Section
          title="Skills"
          summary={skills
            .map((skill) => skill.name)
            .sort((a, b) => a.localeCompare(b))
            .join(", ")}
        >
          {skills.map((skill) => (
            <li key={skill.path} className="flex min-w-0 flex-col">
              <span className="text-foreground">
                /skill:{skill.name}
                <span className="text-muted-foreground">
                  {" "}
                  · {skill.scope}
                  {!skill.modelInvocable && " · only by command"}
                </span>
              </span>
              <span className="line-clamp-2">{skill.description}</span>
              <span className="truncate font-mono" title={skill.path}>
                {skill.path}
              </span>
            </li>
          ))}
        </Section>
      )}
      {templates.length > 0 && (
        <Section
          title="Prompts"
          summary={templates
            .map((template) => `/${template.name}`)
            .sort((a, b) => a.localeCompare(b))
            .join(", ")}
        >
          {templates.map((template) => (
            <li key={template.name} className="flex min-w-0 flex-col">
              <span className="text-foreground">
                /{template.name}
                {template.argumentHint && ` ${template.argumentHint}`}
                <span className="text-muted-foreground">
                  {" "}
                  · {template.scope}
                </span>
              </span>
              <span className="line-clamp-2">{template.description}</span>
            </li>
          ))}
        </Section>
      )}
      {diagnostics.length > 0 && (
        <Section
          title="Warnings"
          tone="warning"
          summary={`${diagnostics.length} ${diagnostics.length === 1 ? "file" : "files"} with problems`}
        >
          {diagnostics.map((diagnostic, index) => (
            <li
              // oxlint-disable-next-line react/no-array-index-key -- one file can have several diagnostics.
              key={index}
              className="flex min-w-0 flex-col"
            >
              <span className="truncate font-mono" title={diagnostic.path}>
                {diagnostic.path}
              </span>
              <span className="text-destructive">{diagnostic.message}</span>
            </li>
          ))}
        </Section>
      )}
    </section>
  );
}
