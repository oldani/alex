import type { LoginPrompt } from "@plugins/providers/contract";
import {
  createEffect,
  createSignal,
  For,
  Match,
  onSettled,
  Show,
  Switch,
  useContext,
} from "solid-js";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ViewPage } from "@/components/ui/view-stack";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { ErrorLine } from "./row";
import { SettingsStackContext } from "./settings-view";

/** A running sign-in: its steps, and the answer it waits for. Leaving it while it runs cancels it. */
export function SignIn(props: { provider: string; login: string }) {
  const state = useContext(AppStateContext);
  const stack = useContext(SettingsStackContext);
  const login = state.data.providers.useLogin(() => props.login);
  const name = () =>
    state.data.providers.statuses()?.find((p) => p.id === props.provider)
      ?.name ?? props.provider;
  const [error, setError] = createSignal("");
  let running = false;
  createEffect(
    () => login.value()?.status,
    (status) => {
      running = status === "running";
      if (status === "cancelled") queueMicrotask(() => stack.back());
    },
  );
  onSettled(() => () => {
    if (running) void login.cancel().catch(() => {});
  });
  const answer = async (step: string, value: string) => {
    setError("");
    try {
      await login.answer(step, value);
    } catch (failure) {
      setError(errorText(failure));
    }
  };
  return (
    <ViewPage title={`Sign in to ${name()}`} mono={false}>
      <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-auto overscroll-contain px-6 py-4 text-sm">
        <Show
          when={login.value()}
          fallback={<p class="text-muted-foreground">Waiting for sign-in…</p>}
        >
          {(value) => (
            <Switch>
              <Match when={value().status === "running" && value()}>
                {(running) => {
                  const r = () =>
                    running() as Extract<
                      ReturnType<typeof value>,
                      { status: "running" }
                    >;
                  return (
                    <>
                      <For each={r().events}>
                        {(event) => (
                          <Switch>
                            <Match when={event.type === "info" && event}>
                              {(info) => (
                                <p>{(info() as { message: string }).message}</p>
                              )}
                            </Match>
                            <Match when={event.type === "auth_url" && event}>
                              {(link) => (
                                <a
                                  href={(link() as { url: string }).url}
                                  target="_blank"
                                  rel="noreferrer"
                                  class="text-link underline underline-offset-4"
                                >
                                  Open sign-in page
                                </a>
                              )}
                            </Match>
                            <Match when={event.type === "device_code" && event}>
                              {(code) => (
                                <p class="flex items-center gap-2">
                                  Enter this code
                                  <span class="font-mono text-base">
                                    {(code() as { userCode: string }).userCode}
                                  </span>
                                  <Button
                                    size="xs"
                                    onClick={() =>
                                      navigator.clipboard.writeText(
                                        (code() as { userCode: string })
                                          .userCode,
                                      )
                                    }
                                  >
                                    Copy code
                                  </Button>
                                </p>
                              )}
                            </Match>
                            <Match when={event.type === "progress" && event}>
                              {(progress) => (
                                <p class="text-muted-foreground">
                                  {(progress() as { message: string }).message}
                                </p>
                              )}
                            </Match>
                          </Switch>
                        )}
                      </For>
                      <Show when={r().prompt} keyed>
                        {(prompt) => (
                          <Prompt prompt={prompt} onAnswer={answer} />
                        )}
                      </Show>
                    </>
                  );
                }}
              </Match>
              <Match when={value().status === "done"}>
                <p>{`Signed in to ${name()}.`}</p>
                <div>
                  <Button size="sm" onClick={() => stack.back()}>
                    Done
                  </Button>
                </div>
              </Match>
              <Match when={value().status === "failed" && value()}>
                {(failed) => (
                  <p role="alert" class="text-destructive">
                    {(failed() as { message: string }).message}
                  </p>
                )}
              </Match>
            </Switch>
          )}
        </Show>
        <ErrorLine>{error()}</ErrorLine>
      </div>
    </ViewPage>
  );
}

function Prompt(props: {
  prompt: LoginPrompt;
  onAnswer: (step: string, value: string) => Promise<void>;
}) {
  const [text, setText] = createSignal("");
  return (
    <Show
      when={props.prompt.type === "select" && props.prompt}
      fallback={
        <form
          class="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (text().trim())
              void props.onAnswer(props.prompt.id, text().trim());
          }}
        >
          <Field class="flex min-w-0 flex-1 flex-col gap-1.5">
            <FieldLabel>{props.prompt.message}</FieldLabel>
            <Input
              type={props.prompt.type === "secret" ? "password" : "text"}
              autocomplete="off"
              value={text()}
              onValueChange={(value) => setText(value)}
            />
          </Field>
          <Button type="submit" variant="primary" disabled={!text().trim()}>
            Continue
          </Button>
        </form>
      }
    >
      {(select) => (
        <div class="flex flex-col gap-2">
          <p>{select().message}</p>
          <For
            each={
              (select() as Extract<LoginPrompt, { type: "select" }>).options
            }
            keyed={(option) => option.id}
          >
            {(option) => (
              <Button
                class="justify-start"
                onClick={() => props.onAnswer(props.prompt.id, option().id)}
              >
                {option().label}
              </Button>
            )}
          </For>
        </div>
      )}
    </Show>
  );
}
