import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { AuthEvent, AuthPrompt } from "@earendil-works/pi-ai";
import type { LoginEvent, LoginPrompt, LoginState } from "@alex/protocol";
import { HttpError } from "../http/errors.js";
import type { createMetaStore } from "../settings/meta.js";
import type { ProviderService } from "./models.js";

export function httpsUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}
type Login = {
  providerId: string;
  state: LoginState;
  controller: AbortController;
  pending?: {
    id: string;
    resolve: (value: string) => void;
    reject: (reason: unknown) => void;
  };
  expiry: ReturnType<typeof setTimeout>;
  removal?: ReturnType<typeof setTimeout>;
  finished: Promise<void>;
};
export function createLogins(
  providers: ProviderService,
  meta: ReturnType<typeof createMetaStore>,
) {
  const logins = new Map<string, Login>();
  const events = new EventEmitter();
  let device: Promise<string> | undefined;
  function deviceId() {
    device ??= (async () => {
      const existing = await meta.getMeta("device_id");
      if (existing) return existing;
      const id = randomUUID();
      await meta.setMeta("device_id", id);
      return id;
    })();
    return device;
  }
  function get(id: string) {
    const login = logins.get(id);
    if (!login)
      throw new HttpError(
        404,
        "login_not_found",
        "Login not found. Start sign-in again.",
      );
    return login;
  }
  function publish(id: string) {
    events.emit(id, get(id).state);
  }
  function finish(id: string, state: LoginState) {
    const login = get(id);
    if (login.state.status !== "running") return;
    login.state = state;
    clearTimeout(login.expiry);
    login.removal = setTimeout(() => {
      logins.delete(id);
      events.removeAllListeners(id);
    }, 60_000);
    login.removal.unref();
    publish(id);
  }
  function cancel(id: string) {
    const login = get(id);
    if (login.state.status !== "running") return;
    finish(id, { status: "cancelled" });
    login.controller.abort();
  }
  function notify(id: string, event: AuthEvent) {
    const login = get(id);
    if (login.state.status !== "running") return;
    if (
      (event.type === "auth_url" && !httpsUrl(event.url)) ||
      (event.type === "device_code" && !httpsUrl(event.verificationUri))
    ) {
      finish(id, { status: "failed", message: "Unexpected login URL" });
      login.controller.abort();
      throw new Error("Unexpected login URL");
    }
    let wire: LoginEvent;
    switch (event.type) {
      case "info":
        wire = {
          type: "info",
          message: event.message,
          ...(event.links
            ? {
                links: event.links
                  .filter((link) => httpsUrl(link.url))
                  .map((link) => ({ ...link })),
              }
            : {}),
        };
        break;
      case "device_code":
        wire = {
          type: event.type,
          userCode: event.userCode,
          verificationUri: event.verificationUri,
          ...(event.expiresInSeconds !== undefined
            ? { expiresInSeconds: event.expiresInSeconds }
            : {}),
        };
        break;
      default:
        wire = event;
    }
    login.state = {
      ...login.state,
      events: [...login.state.events.slice(-99), wire],
    };
    publish(id);
  }
  function prompt(id: string, p: AuthPrompt): Promise<string> {
    const login = get(id);
    const signal = p.signal
      ? AbortSignal.any([login.controller.signal, p.signal])
      : login.controller.signal;
    signal.throwIfAborted();
    const { signal: _signal, ...fields } = p;
    const wire: LoginPrompt =
      fields.type === "select"
        ? {
            ...fields,
            id: randomUUID(),
            options: fields.options.map((o) => ({ ...o })),
          }
        : { ...fields, id: randomUUID() };
    return new Promise((resolve, reject) => {
      function clear() {
        signal.removeEventListener("abort", abort);
        delete login.pending;
        if (login.state.status === "running") {
          const { prompt: _prompt, ...state } = login.state;
          login.state = state;
          publish(id);
        }
      }
      function abort() {
        clear();
        reject(new Error("Prompt cancelled"));
      }
      login.pending = {
        id: wire.id,
        resolve: (value) => {
          clear();
          resolve(value);
        },
        reject: (reason) => {
          clear();
          reject(reason);
        },
      };
      signal.addEventListener("abort", abort, { once: true });
      if (login.state.status === "running") {
        login.state = { ...login.state, prompt: wire };
        publish(id);
      }
    });
  }
  return {
    async start(providerId: string) {
      const provider = providers.provider(providerId);
      if (!provider.auth.oauth)
        throw new HttpError(
          400,
          "bad_request",
          "This provider does not support sign-in",
        );
      const previous = [...logins.entries()].filter(
        ([, l]) => l.providerId === providerId && l.state.status === "running",
      );
      for (const [id] of previous) cancel(id);

      const id = randomUUID();
      const controller = new AbortController();
      const login: Login = {
        providerId,
        controller,
        state: { status: "running", events: [] },
        expiry: setTimeout(() => cancel(id), 10 * 60_000),
        finished: Promise.resolve(),
      };
      login.expiry.unref();
      logins.set(id, login);
      login.finished = (async () => {
        try {
          // Release the previous callback server before binding another.
          await Promise.all(previous.map(([, l]) => l.finished));
          const device = await deviceId();
          controller.signal.throwIfAborted();
          await providers.models.login(
            providerId,
            "oauth",
            {
              signal: controller.signal,
              notify: (e) => notify(id, e),
              prompt: (p) => prompt(id, p),
            },
            { getDeviceId: () => device, agentName: "alex" },
          );
          finish(id, {
            status: "done",
            provider: await providers.status(providerId),
          });
        } catch {
          finish(
            id,
            controller.signal.aborted
              ? { status: "cancelled" }
              : { status: "failed", message: "Sign-in failed. Try again." },
          );
        }
      })();
      return id;
    },
    state: (id: string) => get(id).state,
    answer(id: string, promptId: string, value: string) {
      const login = get(id);
      if (
        login.state.status !== "running" ||
        !login.pending ||
        login.pending.id !== promptId
      )
        throw new HttpError(404, "prompt_not_found", "This prompt has ended");
      const p = login.state.prompt;
      if (p?.type === "select" && !p.options.some((o) => o.id === value))
        throw new HttpError(400, "bad_request", "Choose a sign-in option");
      login.pending.resolve(value);
    },
    cancel,
    subscribe(id: string, listener: (state: LoginState) => void) {
      get(id);
      events.on(id, listener);
      return () => {
        events.off(id, listener);
      };
    },
    async close() {
      for (const [id, login] of logins) {
        cancel(id);
        clearTimeout(login.expiry);
        if (login.removal) clearTimeout(login.removal);
      }
      await Promise.all([...logins.values()].map((l) => l.finished));
      logins.clear();
      events.removeAllListeners();
    },
  };
}
export type Logins = ReturnType<typeof createLogins>;
