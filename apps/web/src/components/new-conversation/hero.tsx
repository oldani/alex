import { Sparkles } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { UnstyledButton } from "@/components/ui/button";
import {
  ProjectLink,
  ProjectTrigger,
  type ProjectMenu,
} from "./project-picker";

/** The glyph, the question and the line under it. Changing the project cross-fades the title. */
export function Hero(props: {
  menu: ProjectMenu;
  projectName: string | undefined;
  onStartWithoutProject: () => void;
  motion: (delay: 0 | 1) => JSX.ClassValue;
}) {
  return (
    <div class="flex flex-col items-center gap-4 text-center">
      <span
        class={[
          "inline-flex size-11 items-center justify-center rounded-3xl bg-ring/10 text-link ring-1 ring-ring/30 ring-inset",
          props.motion(0),
        ]}
      >
        <Sparkles size={20} />
      </span>
      <div class={["flex flex-col items-center", props.motion(0)]}>
        <Show
          when={props.projectName}
          keyed
          fallback={
            <h1 class="text-3xl font-semibold tracking-tight text-balance transition-opacity duration-200 ease-out starting:opacity-0 md:text-4xl">
              What should we build?
            </h1>
          }
        >
          {(name) => (
            <h1 class="text-3xl font-semibold tracking-tight text-balance transition-opacity duration-200 ease-out starting:opacity-0 md:text-4xl">
              What should we build in{" "}
              <ProjectTrigger menu={props.menu} name={name} />?
            </h1>
          )}
        </Show>
        <p class="mt-3 text-sm text-muted-foreground">
          <Show
            when={props.projectName}
            fallback={
              <>
                Alex will work in a scratch folder.{" "}
                <ProjectLink menu={props.menu}>Choose a project</ProjectLink>
              </>
            }
          >
            Or{" "}
            <UnstyledButton
              class="cursor-default rounded-lg text-link underline decoration-ring/60 underline-offset-4 outline-none hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/30"
              onClick={() => props.onStartWithoutProject()}
            >
              start without a project
            </UnstyledButton>
          </Show>
        </p>
      </div>
    </div>
  );
}
