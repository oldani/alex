import { Bot, User } from "@lucide/solid";
import {
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  Show,
  useContext,
} from "solid-js";
import { Badge } from "@/components/ui/badge";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { treeRows } from "@/state/branch-tree";
import { ConversationContext } from "@/state/conversation";

/** Every branch's messages; picking one continues the conversation there, as Edit and Branch from here do. */
export function BranchTreeDialog() {
  const state = useContext(AppStateContext);
  const open = () => state.dialogs.current() === "branches";
  return (
    <Dialog
      open={open()}
      instant={state.dialogs.instant()}
      onOpenChange={(value) => {
        if (!value) state.dialogs.close();
      }}
    >
      <DialogContent
        initialFocus="[data-slot=command-input]"
        class="fixed inset-x-0 top-24 mx-auto flex max-h-3/4 w-full max-w-lg flex-col rounded-3xl max-md:inset-x-2 max-md:top-2 max-md:w-auto max-md:max-w-none"
      >
        <DialogTitle class="sr-only">Branches</DialogTitle>
        <DialogDescription class="sr-only">
          Pick a message to continue the conversation from there.
        </DialogDescription>
        <Show when={open()}>
          <Tree onDone={() => state.dialogs.close()} />
        </Show>
      </DialogContent>
    </Dialog>
  );
}

function Tree(props: { onDone: () => void }) {
  const conversation = useContext(ConversationContext);
  const tree = createMemo(() => conversation.chat.tree());
  const rows = createMemo(() => treeRows(tree()));
  const [failed, setFailed] = createSignal("");
  const pick = async (entry: string) => {
    setFailed("");
    const result = await conversation.branchAt(Number(entry));
    if (result) props.onDone();
    else setFailed(conversation.error());
  };
  return (
    <Command
      onAction={(value) => pick(value)}
      class="flex min-h-0 flex-1 flex-col"
    >
      <div class="border-b border-border p-1">
        <CommandInput
          aria-label="Find a message"
          placeholder="Find a message"
        />
      </div>
      <Errored
        fallback={(error) => (
          <p
            role="alert"
            class="px-4 py-6 text-center text-sm text-muted-foreground"
          >
            {errorText(error())}
          </p>
        )}
      >
        <Loading
          fallback={
            <p class="px-4 py-6 text-center text-sm text-muted-foreground">
              Loading the branches…
            </p>
          }
        >
          <CommandEmpty>No messages match.</CommandEmpty>
          <CommandList class="max-h-96 min-h-0 flex-1">
            <For each={rows()} keyed={(row) => row.node.entry}>
              {(row) => (
                <CommandItem
                  value={row().node.entry}
                  label={row().node.text}
                  style={{
                    "padding-inline-start": `${0.5 + Math.min(row().depth, 8) * 0.75}rem`,
                  }}
                  class={
                    row().onPath ? "text-foreground" : "text-muted-foreground"
                  }
                >
                  <Show
                    when={row().node.role === "user"}
                    fallback={<Bot class="shrink-0 text-muted-foreground" />}
                  >
                    <User class="shrink-0 text-muted-foreground" />
                  </Show>
                  <span class="min-w-0 flex-1 truncate">
                    {row().node.text || "(no text)"}
                  </span>
                  <Show when={row().label}>
                    {(label) => (
                      <span class="shrink-0 font-mono text-xs text-muted-foreground">
                        {label()}
                      </span>
                    )}
                  </Show>
                  <Show when={row().node.entry === tree().position}>
                    <Badge>Current</Badge>
                  </Show>
                </CommandItem>
              )}
            </For>
          </CommandList>
        </Loading>
      </Errored>
      <Show when={failed()}>
        <p
          role="alert"
          class="border-t border-border bg-removed-muted px-3 py-2.5 text-xs text-foreground"
        >
          {failed()}
        </p>
      </Show>
    </Command>
  );
}
