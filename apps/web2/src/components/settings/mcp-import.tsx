import { createSignal, For, Show, useContext } from "solid-js";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { ViewPage } from "@/components/ui/view-stack";
import type { ImportResult } from "@/data/mcp";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { ErrorLine } from "./row";

/** Adds the servers of an `mcpServers` block copied from another app's configuration. */
export function McpImport() {
  const state = useContext(AppStateContext);
  const [text, setText] = createSignal("");
  const [error, setError] = createSignal("");
  const [result, setResult] = createSignal<ImportResult>();
  const submit = async () => {
    setError("");
    setResult(undefined);
    try {
      setResult(await state.data.mcp.importJson(text()));
      setText("");
    } catch (failure) {
      setError(errorText(failure));
    }
  };
  return (
    <ViewPage title="Paste JSON" mono={false}>
      <form
        class="flex min-h-0 flex-1 flex-col gap-3 overflow-auto overscroll-contain px-6 py-4 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Field class="flex flex-col gap-1.5">
          <FieldLabel>Servers</FieldLabel>
          <Textarea
            rows={10}
            spellcheck={false}
            class="font-mono text-xs"
            placeholder={
              '{\n  "mcpServers": {\n    "filesystem": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "."] }\n  }\n}'
            }
            value={text()}
            onValueChange={(value: string) => setText(value)}
          />
          <FieldDescription>
            The “mcpServers” object from Claude, Cursor or another MCP client.
            Servers with a name you already use are skipped.
          </FieldDescription>
        </Field>
        <ErrorLine>{error()}</ErrorLine>
        <Show when={result()}>
          {(done) => (
            <div role="status" class="flex flex-col gap-1 text-xs">
              <Show when={done().added.length > 0}>
                <p>{`Added ${done().added.join(", ")}.`}</p>
              </Show>
              <For each={done().skipped}>
                {(skipped) => (
                  <p class="text-destructive">
                    {`Skipped ${skipped.name}: ${skipped.reason}`}
                  </p>
                )}
              </For>
            </div>
          )}
        </Show>
        <div>
          <Button type="submit" disabled={!text().trim()}>
            Add servers
          </Button>
        </div>
      </form>
    </ViewPage>
  );
}
