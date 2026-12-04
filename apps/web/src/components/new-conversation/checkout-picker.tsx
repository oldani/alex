import { Check, ChevronDown, Folder, GitFork } from "@lucide/solid";
import { Show } from "solid-js";
import { buttonClass } from "@/components/ui/button";
import {
  Menu,
  MenuContent,
  MenuGroupLabel,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/menu";
import type { Checkout } from "@/state/new-conversation-draft";

/** Where Alex works: the project's current checkout, or a new worktree. Git projects only. */
export function CheckoutPicker(props: {
  value: Checkout;
  onChange: (value: Checkout) => void;
  displayPath: string;
  branch: string;
  worktreeBranch: string;
  base: string;
}) {
  return (
    <Menu>
      <MenuTrigger
        class={[
          buttonClass({ variant: "ghost", size: "sm", iconSide: "end" }),
          "ps-2.5 pe-2 font-normal text-muted-foreground",
        ]}
      >
        <Show when={props.value === "worktree"} fallback={<Folder />}>
          <GitFork />
        </Show>
        {props.value === "worktree" ? "New worktree" : "Current checkout"}
        <ChevronDown size={12} strokeWidth={2} />
      </MenuTrigger>
      <MenuContent align="start" class="w-72">
        <MenuRadioGroup
          value={props.value}
          onValueChange={(value) => props.onChange(value as Checkout)}
        >
          <MenuGroupLabel>Where Alex works</MenuGroupLabel>
          <MenuRadioItem
            value="current"
            label="Current checkout"
            closeOnSelect
            class="items-start"
          >
            <Folder class="mt-0.5 shrink-0 text-muted-foreground" />
            <span class="flex min-w-0 flex-1 flex-col">
              <span>Current checkout</span>
              <span class="text-xs text-muted-foreground">
                Edits files in{" "}
                <span class="font-mono">{props.displayPath}</span>
                <Show when={props.branch}>
                  {" "}
                  on <span class="font-mono">{props.branch}</span>
                </Show>
              </span>
            </span>
            <MenuItemIndicator class="mt-0.5 shrink-0">
              <Check strokeWidth={2} />
            </MenuItemIndicator>
          </MenuRadioItem>
          <MenuRadioItem
            value="worktree"
            label="New worktree"
            closeOnSelect
            class="items-start"
          >
            <GitFork class="mt-0.5 shrink-0 text-muted-foreground" />
            <span class="flex min-w-0 flex-1 flex-col">
              <span>New worktree</span>
              <span class="text-xs text-muted-foreground">
                An isolated copy on a new branch,{" "}
                <span class="font-mono">{props.worktreeBranch}</span>
                <Show when={props.base}>
                  , from <span class="font-mono">{props.base}</span>
                </Show>
                . Your checkout stays untouched.
              </span>
            </span>
            <MenuItemIndicator class="mt-0.5 shrink-0">
              <Check strokeWidth={2} />
            </MenuItemIndicator>
          </MenuRadioItem>
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
