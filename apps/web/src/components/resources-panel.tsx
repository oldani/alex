import { BookOpen, TriangleAlert } from "lucide-react";
import type { Resources } from "@alex/protocol";
import type { ResourcesState } from "@/features/composer/use-resources";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";

const basename = (path: string) => path.split("/").at(-1) ?? path;
const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/** "3 skills · AGENTS.md": what the trigger summarizes. */
export function resourcesSummary(resources: Resources) {
  const parts: string[] = [];
  if (resources.skills.length > 0)
    parts.push(plural(resources.skills.length, "skill"));
  const names = [
    ...new Set(resources.contextFiles.map((file) => basename(file.path))),
  ];
  if (names.length > 0) parts.push(names.join(", "));
  if (resources.templates.length > 0)
    parts.push(plural(resources.templates.length, "template"));
  return parts.join(" · ") || "No resources";
}

function Section({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: React.ReactNode[];
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium">{title}</h3>
      {children.length > 0 ? (
        <ul className="flex flex-col gap-1.5">{children}</ul>
      ) : (
        <p className="text-xs text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}

/** What the conversation loads: context files, skills, templates, and what was skipped. Replaces pi's startup header. */
export function ResourcesPanel({ state }: { state: ResourcesState }) {
  const { resources, error, loading } = state;
  const warnings = resources?.diagnostics.length ?? 0;
  return (
    <Popover
      onOpenChange={(open) => {
        if (open) state.refresh();
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="hidden max-w-64 text-muted-foreground md:inline-flex"
            aria-label="Loaded resources"
          />
        }
      >
        {warnings > 0 ? (
          <TriangleAlert data-icon="inline-start" />
        ) : (
          <BookOpen data-icon="inline-start" />
        )}
        <span className="truncate">
          {resources ? resourcesSummary(resources) : "Resources"}
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-[70dvh] w-96 max-w-[calc(100vw-2rem)] gap-4 overflow-y-auto"
      >
        {!resources ? (
          <p role="status" className="flex items-center gap-2 text-xs">
            {loading ? <Spinner /> : (error ?? "Unable to load resources")}
          </p>
        ) : (
          <>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            <Section
              title="Context files"
              empty="No AGENTS.md or CLAUDE.md found"
            >
              {resources.contextFiles.map((file) => (
                <li key={file.path} className="flex flex-col">
                  <span className="truncate font-mono" title={file.path}>
                    {file.displayPath}
                  </span>
                  <span className="text-muted-foreground">
                    {file.scope === "global" ? "Global" : "Project"} ·{" "}
                    {file.bytes.toLocaleString()} bytes
                  </span>
                </li>
              ))}
            </Section>
            <Section title="Skills" empty="No skills found">
              {resources.skills.map((skill) => (
                <li key={skill.path} className="flex flex-col">
                  <span className="font-medium">
                    /skill:{skill.name}
                    {!skill.modelInvocable && (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        · only by command
                      </span>
                    )}
                  </span>
                  <span className="line-clamp-2 text-muted-foreground">
                    {skill.description}
                  </span>
                </li>
              ))}
            </Section>
            <Section title="Prompt templates" empty="No templates found">
              {resources.templates.map((template) => (
                <li key={template.name} className="flex flex-col">
                  <span className="font-medium">
                    /{template.name}
                    {template.argumentHint && (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        {template.argumentHint}
                      </span>
                    )}
                  </span>
                  <span className="line-clamp-2 text-muted-foreground">
                    {template.description}
                  </span>
                </li>
              ))}
            </Section>
            {warnings > 0 && (
              <Section title="Not loaded or with problems" empty="">
                {resources.diagnostics.map((diagnostic, index) => (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: one file can have several diagnostics.
                    key={index}
                    className="flex flex-col"
                  >
                    <span
                      className="truncate font-mono"
                      title={diagnostic.path}
                    >
                      {diagnostic.path}
                    </span>
                    <span className="text-destructive">
                      {diagnostic.message}
                    </span>
                  </li>
                ))}
              </Section>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
