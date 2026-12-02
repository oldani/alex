import { ChevronRight } from "@lucide/solid";
import type { Instance, ServerView } from "@plugins/mcp/contract";
import { createSignal, For, Show, useContext } from "solid-js";
import { Button, UnstyledButton } from "@/components/ui/button";
import { StatusDot, type DotTone } from "@/components/ui/status-dot";
import { Switch } from "@/components/ui/switch";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { ErrorLine, SettingGroup } from "./row";
import { SettingsStackContext } from "./settings-view";

/** How a server is doing, from its instances: a short label, and whether it needs the owner. */
export function serverStatus(
  server: ServerView,
  instances: readonly Instance[],
): { label: string; tone?: DotTone; problem?: true } {
  if (!server.enabled) return { label: "Off" };
  const own = instances.filter((i) => i.server === server.name);
  const tools = Math.max(0, ...own.map((i) => i.tools.length));
  const count = tools === 1 ? "1 tool" : `${tools} tools`;
  if (own.some((i) => i.status === "sign-in"))
    return { label: "Sign-in needed", tone: "attention", problem: true };
  if (own.some((i) => i.status === "failed"))
    return { label: "Failed", problem: true };
  if (own.length === 0)
    return {
      label: server.config.shared ? "Starting…" : "Starts with a conversation",
    };
  if (own.some((i) => i.status === "starting"))
    return { label: "Starting…", tone: "working" };
  if (server.config.shared)
    return { label: `Connected · ${count}`, tone: "connected" };
  return {
    label: `Running in ${own.length === 1 ? "1 conversation" : `${own.length} conversations`} · ${count}`,
    tone: "connected",
  };
}

/** The owner's MCP servers: one row each, with its status and on/off switch. */
export function McpSettings() {
  const state = useContext(AppStateContext);
  const stack = useContext(SettingsStackContext);
  const mcp = state.data.mcp;
  const [error, setError] = createSignal("");
  const [pending, setPending] = createSignal<{ name: string; on: boolean }>();
  const enabled = (server: ServerView) => {
    const change = pending();
    return change?.name === server.name ? change.on : server.enabled;
  };
  const toggle = async (name: string, on: boolean) => {
    setError("");
    setPending({ name, on });
    try {
      await mcp.setEnabled(name, on);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setPending(undefined);
    }
  };
  return (
    <>
      <SettingGroup description="Servers whose tools agents can call from code mode. A command runs once per conversation in its folder, unless it’s shared.">
        <ErrorLine>{error()}</ErrorLine>
        <Show
          when={mcp.servers()}
          fallback={
            <p class="py-3 text-sm text-muted-foreground">Loading servers…</p>
          }
        >
          {(servers) => (
            <Show
              when={servers().length > 0}
              fallback={
                <p class="py-3 text-sm text-muted-foreground">
                  No MCP servers yet. Add one, or paste the{" "}
                  <code class="font-mono text-xs">mcpServers</code> block from
                  another app.
                </p>
              }
            >
              <ul class="flex flex-col">
                <For each={servers()} keyed={(server) => server.name}>
                  {(server) => {
                    const status = () =>
                      serverStatus(server(), mcp.instances() ?? []);
                    return (
                      <li class="flex items-center gap-2 border-t border-border first:border-t-0">
                        <UnstyledButton
                          data-mcp-server={server().name}
                          onClick={() =>
                            stack.open(
                              { kind: "mcp-server", name: server().name },
                              `[data-mcp-server="${server().name}"]`,
                            )
                          }
                          class="flex min-w-0 flex-1 cursor-default items-center gap-3 rounded-xl py-3 text-start text-sm outline-none transition-hover hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30"
                        >
                          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span class="truncate font-mono">
                              {server().name}
                            </span>
                            <span class="flex items-center gap-1.5 text-xs text-subtle-foreground">
                              <Show when={status().tone}>
                                {(tone) => <StatusDot tone={tone()} />}
                              </Show>
                              <span
                                class={{
                                  "text-destructive": !!status().problem,
                                }}
                              >
                                {status().label}
                              </span>
                            </span>
                          </span>
                          <ChevronRight
                            size={12}
                            class="text-muted-foreground"
                          />
                        </UnstyledButton>
                        <Switch
                          aria-label={`Turn on ${server().name}`}
                          checked={enabled(server())}
                          disabled={!!pending()}
                          onCheckedChange={(checked) =>
                            toggle(server().name, checked)
                          }
                        />
                      </li>
                    );
                  }}
                </For>
              </ul>
            </Show>
          )}
        </Show>
      </SettingGroup>
      <div class="flex flex-wrap gap-2 pt-4">
        <Button
          size="sm"
          data-mcp-add=""
          onClick={() =>
            stack.open({ kind: "mcp-form", name: null }, "[data-mcp-add]")
          }
        >
          Add server
        </Button>
        <Button
          size="sm"
          variant="ghost"
          data-mcp-import=""
          onClick={() =>
            stack.open({ kind: "mcp-import" }, "[data-mcp-import]")
          }
        >
          Paste JSON
        </Button>
      </div>
    </>
  );
}
