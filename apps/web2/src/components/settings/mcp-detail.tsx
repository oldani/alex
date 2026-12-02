import { createMemo, createSignal, For, Show, useContext } from "solid-js";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StatusDot } from "@/components/ui/status-dot";
import { ViewPage } from "@/components/ui/view-stack";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { serverStatus } from "./mcp";
import { ErrorLine, SettingGroup, SettingRow } from "./row";
import { SettingsStackContext } from "./settings-view";

/** One MCP server: its status and errors, its tools, sign-in, and Edit, Restart and Remove. */
export function McpServerDetail(props: { name: string }) {
  const state = useContext(AppStateContext);
  const stack = useContext(SettingsStackContext);
  const mcp = state.data.mcp;
  const server = createMemo(() =>
    mcp.servers()?.find((s) => s.name === props.name),
  );
  const instances = createMemo(() =>
    (mcp.instances() ?? []).filter((i) => i.server === props.name),
  );
  /** The instance whose tools and instructions show: a connected one if any. */
  const listed = createMemo(
    () => instances().find((i) => i.status === "connected") ?? instances()[0],
  );
  const errors = createMemo(() => [
    ...new Set(instances().flatMap((i) => (i.error ? [i.error] : []))),
  ]);
  const signIn = createMemo(() =>
    mcp.signIns()?.find((s) => s.server === props.name),
  );
  const [error, setError] = createSignal("");
  const [authorizeUrl, setAuthorizeUrl] = createSignal("");
  const [pasted, setPasted] = createSignal("");
  const run = (work: Promise<unknown>) => {
    setError("");
    return work.catch((failure: unknown) => setError(errorText(failure)));
  };
  /** An HTTP server without an Authorization header signs in with OAuth when it asks to. */
  const oauth = () => {
    const config = server()?.config;
    return (
      config?.kind === "http" &&
      !config.headers.some((h) => h.key.toLowerCase() === "authorization")
    );
  };
  const startSignIn = () =>
    run(
      mcp.signIn(props.name).then((start) => {
        if (start.kind === "redirect") setAuthorizeUrl(start.url);
      }),
    );
  return (
    <ViewPage title={props.name} mono>
      <div class="min-h-0 flex-1 overflow-auto overscroll-contain px-6 pb-6">
        <Show
          when={server()}
          fallback={
            <p class="py-3 text-sm text-muted-foreground">
              This server was removed.
            </p>
          }
        >
          {(s) => {
            const status = () => serverStatus(s(), mcp.instances() ?? []);
            return (
              <>
                <p class="flex items-center gap-1.5 py-3 text-xs text-subtle-foreground">
                  <Show when={status().tone}>
                    {(tone) => <StatusDot tone={tone()} />}
                  </Show>
                  <span class={{ "text-destructive": !!status().problem }}>
                    {status().label}
                  </span>
                </p>
                <Show when={s().config.description}>
                  {(description) => <p class="pb-3 text-sm">{description()}</p>}
                </Show>
                <ErrorLine>{error()}</ErrorLine>
                <For each={errors()}>
                  {(message) => (
                    <pre class="mb-3 max-h-48 overflow-auto rounded-xl bg-muted p-3 font-mono text-xs whitespace-pre-wrap text-destructive">
                      {message}
                    </pre>
                  )}
                </For>
                <Show when={oauth()}>
                  <SettingGroup
                    title="Sign-in"
                    description="This server signs in with OAuth. Its tokens stay on your computer."
                  >
                    <Show
                      when={status().label !== "Sign-in needed"}
                      fallback={
                        <SettingRow label="Not signed in">
                          <Button size="sm" onClick={startSignIn}>
                            Sign in
                          </Button>
                        </SettingRow>
                      }
                    >
                      <SettingRow label="Signed in, or no sign-in asked for">
                        <Button size="sm" variant="ghost" onClick={startSignIn}>
                          Sign in again
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setAuthorizeUrl("");
                            return run(mcp.signOut(props.name));
                          }}
                        >
                          Sign out
                        </Button>
                      </SettingRow>
                    </Show>
                    <Show when={signIn()}>
                      {(flow) => (
                        <div class="flex flex-col gap-2 border-t border-border py-3 text-sm">
                          <Show
                            when={flow().status === "waiting"}
                            fallback={
                              <p class="text-xs text-destructive">
                                {flow().error ?? "The sign-in failed."}
                              </p>
                            }
                          >
                            <Show when={authorizeUrl()}>
                              <a
                                href={authorizeUrl()}
                                target="_blank"
                                rel="noopener noreferrer"
                                class={buttonClass({ size: "sm" })}
                              >
                                Continue in the browser
                              </a>
                            </Show>
                            <form
                              class="flex items-end gap-2"
                              onSubmit={(event) => {
                                event.preventDefault();
                                const url = pasted().trim();
                                if (!url) return;
                                void run(
                                  mcp.paste(flow().id, url).then(() => {
                                    setPasted("");
                                    setAuthorizeUrl("");
                                  }),
                                );
                              }}
                            >
                              <Field class="flex min-w-0 flex-1 flex-col gap-1.5">
                                <FieldLabel>
                                  If the browser can’t return here, paste the
                                  address it ended on
                                </FieldLabel>
                                <Input
                                  autocomplete="off"
                                  placeholder="http://127.0.0.1:…/callback?code=…"
                                  value={pasted()}
                                  onValueChange={(value) => setPasted(value)}
                                />
                              </Field>
                              <Button type="submit" disabled={!pasted().trim()}>
                                Finish
                              </Button>
                            </form>
                          </Show>
                        </div>
                      )}
                    </Show>
                  </SettingGroup>
                </Show>
                <Show when={listed()?.tools.length}>
                  <SettingGroup title="Tools">
                    <For each={listed()?.tools ?? []} keyed={(t) => t.name}>
                      {(tool) => (
                        <div class="flex flex-col gap-0.5 border-t border-border py-2.5 text-sm first:border-t-0">
                          <span class="font-mono text-xs">{tool().name}</span>
                          <Show when={tool().description}>
                            <span class="line-clamp-3 text-xs text-subtle-foreground">
                              {tool().description}
                            </span>
                          </Show>
                        </div>
                      )}
                    </For>
                  </SettingGroup>
                </Show>
                <Show when={listed()?.instructions}>
                  {(instructions) => (
                    <SettingGroup title="Instructions">
                      <p class="py-2 text-xs whitespace-pre-wrap text-subtle-foreground">
                        {instructions()}
                      </p>
                    </SettingGroup>
                  )}
                </Show>
                <div class="flex flex-wrap gap-2 pt-4">
                  <Button
                    size="sm"
                    data-mcp-edit=""
                    onClick={() =>
                      stack.open(
                        { kind: "mcp-form", name: props.name },
                        "[data-mcp-edit]",
                      )
                    }
                  >
                    Edit
                  </Button>
                  <Show when={s().enabled}>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => run(mcp.restart(props.name))}
                    >
                      Restart
                    </Button>
                  </Show>
                  <AlertDialog>
                    <AlertDialogTrigger
                      class={[
                        buttonClass({ variant: "ghost", size: "sm" }),
                        "text-destructive",
                      ]}
                    >
                      Remove
                    </AlertDialogTrigger>
                    <AlertDialogContent class="flex flex-col gap-3 text-sm">
                      <AlertDialogTitle>{`Remove ${props.name}?`}</AlertDialogTitle>
                      <AlertDialogDescription class="text-subtle-foreground">
                        Its processes stop, and conversations lose its tools on
                        their next turn. Its settings and sign-in are deleted.
                      </AlertDialogDescription>
                      <div class="mt-2 flex justify-end gap-2">
                        <AlertDialogClose
                          render={(closeProps) => (
                            <Button {...closeProps} variant="ghost" />
                          )}
                        >
                          Cancel
                        </AlertDialogClose>
                        <AlertDialogClose
                          value="confirm"
                          data-agent-confirm="Removes the MCP server and its sign-in"
                          action={() =>
                            run(mcp.remove(props.name).then(() => stack.back()))
                          }
                          render={(closeProps) => (
                            <Button {...closeProps} variant="primary" />
                          )}
                        >
                          Remove
                        </AlertDialogClose>
                      </div>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </>
            );
          }}
        </Show>
      </div>
    </ViewPage>
  );
}
