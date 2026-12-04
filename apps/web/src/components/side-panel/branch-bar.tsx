import { GitBranch } from "@lucide/solid";
import { Show } from "solid-js";
import type { Repo } from "@plugins/files/contract";
import { branchLabel } from "@/state/git-branch-control";

export function BranchBar(props: { repo: Repo | undefined }) {
  return (
    <Show when={props.repo}>
      {(repo) => (
        <div class="flex h-8 items-center gap-2 px-2 text-subtle-foreground">
          <GitBranch />
          <span class="truncate font-mono text-xs">
            {branchLabel(repo().branch, repo().head)}
          </span>
        </div>
      )}
    </Show>
  );
}
