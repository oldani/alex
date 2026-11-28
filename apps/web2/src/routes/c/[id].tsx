import { useParams } from "@solidjs/router";
import { Show, useContext } from "solid-js";
import { StatusDot } from "@/components/ui/status-dot";
import { AppDataContext } from "@/data/app-data";
import { groupOf, projectName } from "@/state/app-state";

const statusText = {
  attention: "Needs you",
  working: "Running",
  settled: "Settled",
} as const;

export default function ConversationPage() {
  const params = useParams<{ id: string }>();
  const data = useContext(AppDataContext);
  const row = data.conversations.useRow(() => params.id);
  const group = () => {
    const value = row();
    return value
      ? groupOf(value, data.conversations.statuses()?.[value.id]?.working)
      : undefined;
  };
  return (
    <div class="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <Show
        when={row()}
        fallback={
          <p class="text-sm text-muted-foreground">
            {row() === null ? "This conversation was deleted." : ""}
          </p>
        }
      >
        {(value) => (
          <>
            <h1 class="max-w-2xl text-3xl font-semibold tracking-tight md:text-4xl">
              {value().title}
            </h1>
            <p class="flex items-center gap-2 text-sm text-muted-foreground">
              <span class="font-mono text-xs">
                {projectName(value().projectId, data.projects.projects())}
              </span>
              <Show when={group()}>
                {(g) => (
                  <>
                    <StatusDot tone={g()} />
                    {statusText[g()]}
                  </>
                )}
              </Show>
            </p>
          </>
        )}
      </Show>
      <p class="text-sm text-subtle-foreground">
        The conversation view isn't in web2 yet.
      </p>
    </div>
  );
}
