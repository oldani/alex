import { Plus, X } from "@lucide/solid";
import {
  createSignal,
  createStore,
  For,
  Show,
  untrack,
  useContext,
} from "solid-js";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { ViewPage } from "@/components/ui/view-stack";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import {
  draftOf,
  inputOf,
  type PairDraft,
  type ServerDraft,
} from "@/state/mcp-form";
import { ErrorLine, SettingRow } from "./row";
import { SettingsStackContext } from "./settings-view";

/** Adds an MCP server (`name` null) or edits one: a command it runs, or a URL it connects to. */
export function McpServerForm(props: { name: string | null }) {
  const state = useContext(AppStateContext);
  const stack = useContext(SettingsStackContext);
  const mcp = state.data.mcp;
  // The form edits the server it opened for, even if it's renamed meanwhile.
  const editing = untrack(() => props.name);
  const [draft, setDraft] = createStore<ServerDraft>(
    draftOf(
      editing === null
        ? undefined
        : mcp.servers()?.find((s) => s.name === editing),
    ),
  );
  const [error, setError] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const set = <K extends keyof ServerDraft>(key: K, value: ServerDraft[K]) =>
    setDraft((d) => {
      d[key] = value;
    });
  const save = async () => {
    setError("");
    setSaving(true);
    try {
      const name = draft.name.trim();
      await mcp.upsert({
        previous: editing,
        name,
        enabled: draft.enabled,
        config: inputOf(draft),
      });
      if (editing === null)
        stack.resetTo(
          { kind: "mcp-server", name },
          `[data-mcp-server="${name}"]`,
        );
      else if (editing !== name)
        stack.resetTo(
          { kind: "mcp-server", name },
          `[data-mcp-server="${name}"]`,
        );
      else stack.back();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  };
  return (
    <ViewPage title={editing ?? "Add server"} mono={editing !== null}>
      <form
        class="flex min-h-0 flex-1 flex-col gap-4 overflow-auto overscroll-contain px-6 py-4 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field class="flex flex-col gap-1.5">
          <FieldLabel>Name</FieldLabel>
          <Input
            autocomplete="off"
            spellcheck={false}
            class="font-mono"
            placeholder="github"
            value={draft.name}
            onValueChange={(value) => set("name", value)}
          />
          <FieldDescription>
            Letters, digits, “-” and “_”. Agents find its tools as
            mcp__name__tool.
          </FieldDescription>
        </Field>
        <SegmentedControl
          aria-label="Server type"
          value={draft.kind}
          onValueChange={(value) => {
            if (value !== "stdio" && value !== "http") return;
            set("kind", value);
            // A URL connects once for everybody by default; a command runs per conversation.
            if (editing === null) set("shared", value === "http");
          }}
          class="self-start"
        >
          <SegmentedControlItem value="stdio">Command</SegmentedControlItem>
          <SegmentedControlItem value="http">URL</SegmentedControlItem>
        </SegmentedControl>
        <Show
          when={draft.kind === "stdio"}
          fallback={
            <>
              <Field class="flex flex-col gap-1.5">
                <FieldLabel>URL</FieldLabel>
                <Input
                  type="url"
                  autocomplete="off"
                  spellcheck={false}
                  class="font-mono"
                  placeholder="https://example.com/mcp"
                  value={draft.url}
                  onValueChange={(value) => set("url", value)}
                />
                <FieldDescription>
                  A Streamable HTTP endpoint. Without an Authorization header,
                  Alex signs in with OAuth when the server asks.
                </FieldDescription>
              </Field>
              <Pairs
                title="Headers"
                empty="No headers"
                keyPlaceholder="Authorization"
                pairs={draft.headers}
                onChange={(pairs) => set("headers", pairs)}
              />
              <Field class="flex flex-col gap-1.5">
                <FieldLabel>OAuth client ID</FieldLabel>
                <Input
                  autocomplete="off"
                  spellcheck={false}
                  placeholder="Registered automatically"
                  value={draft.clientId}
                  onValueChange={(value) => set("clientId", value)}
                />
              </Field>
              <div class="flex gap-2">
                <Field class="flex min-w-0 flex-1 flex-col gap-1.5">
                  <FieldLabel>OAuth scopes</FieldLabel>
                  <Input
                    autocomplete="off"
                    spellcheck={false}
                    placeholder="The server’s"
                    value={draft.scope}
                    onValueChange={(value) => set("scope", value)}
                  />
                </Field>
                <Field class="flex w-32 flex-col gap-1.5">
                  <FieldLabel>Callback port</FieldLabel>
                  <Input
                    inputmode="numeric"
                    placeholder="Any"
                    value={draft.callbackPort}
                    onValueChange={(value) => set("callbackPort", value)}
                  />
                </Field>
              </div>
            </>
          }
        >
          <Field class="flex flex-col gap-1.5">
            <FieldLabel>Command</FieldLabel>
            <Input
              autocomplete="off"
              spellcheck={false}
              class="font-mono"
              placeholder="npx"
              value={draft.command}
              onValueChange={(value) => set("command", value)}
            />
          </Field>
          <Args args={draft.args} onChange={(args) => set("args", args)} />
          <Field class="flex flex-col gap-1.5">
            <FieldLabel>Working folder</FieldLabel>
            <Input
              autocomplete="off"
              spellcheck={false}
              class="font-mono"
              placeholder="The conversation’s folder"
              value={draft.cwd}
              onValueChange={(value) => set("cwd", value)}
            />
            <FieldDescription>
              Relative paths start from the conversation’s folder (your home
              folder when shared).
            </FieldDescription>
          </Field>
          <Pairs
            title="Environment variables"
            empty="No variables"
            keyPlaceholder="API_KEY"
            pairs={draft.env}
            onChange={(pairs) => set("env", pairs)}
          />
        </Show>
        <Field class="flex flex-col gap-1.5">
          <FieldLabel>Description</FieldLabel>
          <Input
            autocomplete="off"
            placeholder="What it offers, in a sentence"
            value={draft.description}
            onValueChange={(value) => set("description", value)}
          />
          <FieldDescription>
            Agents read it beside the server’s tools.
          </FieldDescription>
        </Field>
        <Field class="flex w-40 flex-col gap-1.5">
          <FieldLabel>Timeout in seconds</FieldLabel>
          <Input
            inputmode="numeric"
            placeholder="Default"
            value={draft.timeout}
            onValueChange={(value) => set("timeout", value)}
          />
        </Field>
        <div class="flex flex-col">
          <SettingRow
            label="Share across conversations"
            description={
              draft.kind === "stdio"
                ? "One process for every conversation instead of one per conversation, started in your home folder."
                : "One connection for every conversation."
            }
          >
            <Switch
              aria-label="Share across conversations"
              checked={draft.shared}
              onCheckedChange={(checked) => set("shared", checked)}
            />
          </SettingRow>
          <SettingRow label="On">
            <Switch
              aria-label="On"
              checked={draft.enabled}
              onCheckedChange={(checked) => set("enabled", checked)}
            />
          </SettingRow>
        </div>
        <ErrorLine>{error()}</ErrorLine>
        <div class="flex gap-2">
          <Button type="submit" disabled={saving() || !draft.name.trim()}>
            {editing === null ? "Add server" : "Save"}
          </Button>
          <Button type="button" variant="ghost" onClick={() => stack.back()}>
            Cancel
          </Button>
        </div>
      </form>
    </ViewPage>
  );
}

/** One row per argument, kept exactly as typed. */
function Args(props: {
  args: readonly string[];
  onChange: (args: string[]) => void;
}) {
  return (
    <fieldset class="flex flex-col gap-1.5">
      <legend class="pb-1.5 text-sm font-medium">Arguments</legend>
      <For
        each={props.args}
        keyed={false}
        fallback={<p class="text-xs text-muted-foreground">No arguments</p>}
      >
        {(arg, index) => (
          <div class="flex items-center gap-2">
            <Input
              aria-label={`Argument ${index + 1}`}
              autocomplete="off"
              spellcheck={false}
              class="min-w-0 flex-1 font-mono"
              value={arg()}
              onValueChange={(value) =>
                props.onChange(
                  props.args.map((a, i) => (i === index ? value : a)),
                )
              }
            />
            <IconButton
              label={`Remove argument ${index + 1}`}
              size="sm"
              onClick={() =>
                props.onChange(props.args.filter((_, i) => i !== index))
              }
            >
              <X />
            </IconButton>
          </div>
        )}
      </For>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        class="self-start"
        onClick={() => props.onChange([...props.args, ""])}
      >
        <Plus />
        Add argument
      </Button>
    </fieldset>
  );
}

/** Key and value rows; a stored value stays hidden and unchanged unless the owner types a new one. */
function Pairs(props: {
  title: string;
  empty: string;
  keyPlaceholder: string;
  pairs: readonly PairDraft[];
  onChange: (pairs: PairDraft[]) => void;
}) {
  const update = (index: number, change: Partial<PairDraft>) =>
    props.onChange(
      props.pairs.map((pair, i) =>
        i === index ? { ...pair, ...change } : pair,
      ),
    );
  return (
    <fieldset class="flex flex-col gap-1.5">
      <legend class="pb-1.5 text-sm font-medium">{props.title}</legend>
      <For
        each={props.pairs}
        keyed={false}
        fallback={<p class="text-xs text-muted-foreground">{props.empty}</p>}
      >
        {(pair, index) => (
          <div class="flex items-center gap-2">
            <Input
              aria-label={`${props.title}: name`}
              autocomplete="off"
              spellcheck={false}
              class="min-w-0 flex-1 font-mono"
              placeholder={props.keyPlaceholder}
              value={pair().key}
              onValueChange={(value) =>
                update(index, {
                  key: value,
                  // A renamed key has no stored value to keep.
                  stored: pair().stored && value === pair().key,
                })
              }
            />
            <Input
              aria-label={`${props.title}: value`}
              type="password"
              autocomplete="off"
              class="min-w-0 flex-1 font-mono"
              placeholder={pair().stored ? "Unchanged" : "Value"}
              value={pair().value}
              onValueChange={(value) => update(index, { value })}
            />
            <IconButton
              label={`Remove ${pair().key || "row"}`}
              size="sm"
              onClick={() =>
                props.onChange(props.pairs.filter((_, i) => i !== index))
              }
            >
              <X />
            </IconButton>
          </div>
        )}
      </For>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        class="self-start"
        onClick={() =>
          props.onChange([
            ...props.pairs,
            { key: "", value: "", stored: false },
          ])
        }
      >
        <Plus />
        Add
      </Button>
    </fieldset>
  );
}
