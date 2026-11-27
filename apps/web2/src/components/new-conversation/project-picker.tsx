import { Check, ChevronDown } from "@lucide/solid";
import type { Project } from "@plugins/projects/contract";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import {
  createMenuController,
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
  type MenuController,
} from "@/components/ui/menu";

export type ProjectMenu = MenuController;

export const createProjectMenu = () => createMenuController<unknown, string>();

/** Picks the new conversation's project: the projects, No project, and Add project…. */
export function ProjectPicker(props: {
  menu: ProjectMenu;
  projects: readonly Project[];
  current: Project | null | undefined;
  onSelect: (id: string | null) => void;
  onAddProject: () => void;
  children: JSX.Element;
}) {
  return (
    <Menu controller={props.menu}>
      {props.children}
      <MenuContent align="center" class="w-72">
        <MenuRadioGroup
          value={
            props.current === undefined ? null : (props.current?.id ?? "none")
          }
          onValueChange={(value) =>
            props.onSelect(value === "none" ? null : value)
          }
        >
          <MenuGroup>
            <MenuGroupLabel>Projects</MenuGroupLabel>
            <For each={props.projects} keyed={(project) => project.id}>
              {(project) => (
                <MenuRadioItem
                  value={project().id}
                  label={project().name}
                  disabled={project().missing}
                  closeOnSelect
                  class="items-start"
                >
                  <span class="flex min-w-0 flex-1 flex-col">
                    <span class="truncate">{project().name}</span>
                    <span class="truncate font-mono text-xs text-muted-foreground">
                      {project().missing
                        ? "Folder not found"
                        : project().displayPath}
                    </span>
                  </span>
                  <MenuItemIndicator class="mt-0.5 shrink-0">
                    <Check strokeWidth={2} />
                  </MenuItemIndicator>
                </MenuRadioItem>
              )}
            </For>
          </MenuGroup>
          <MenuSeparator />
          <MenuRadioItem value="none" closeOnSelect>
            <span class="flex-1">No project</span>
            <MenuItemIndicator class="shrink-0">
              <Check strokeWidth={2} />
            </MenuItemIndicator>
          </MenuRadioItem>
        </MenuRadioGroup>
        <MenuItem onSelect={() => props.onAddProject()}>Add project…</MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** The project name in the question: a trigger with the menu's chevron. */
export function ProjectTrigger(props: { menu: ProjectMenu; name: string }) {
  return (
    <MenuTrigger
      id="project-trigger"
      controller={props.menu}
      aria-label={`Project: ${props.name}. Change project`}
      class="group inline-flex cursor-default items-baseline gap-1 rounded-xl underline decoration-ring/60 decoration-2 underline-offset-4 outline-none transition-hover hover:text-link hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/30"
    >
      {props.name}
      <ChevronDown
        size={20}
        strokeWidth={2}
        class="self-center transition-[rotate] duration-200 ease-out group-data-open:rotate-180"
      />
    </MenuTrigger>
  );
}

export function ProjectLink(props: { menu: ProjectMenu; children: string }) {
  return (
    <Show when={props.children}>
      <MenuTrigger
        controller={props.menu}
        class="cursor-default rounded-lg text-link underline decoration-ring/60 underline-offset-4 outline-none hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/30"
      >
        {props.children}
      </MenuTrigger>
    </Show>
  );
}
