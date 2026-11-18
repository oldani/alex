import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { AuthEvent, AuthPrompt } from "@earendil-works/pi-ai";
import type { LoginEvent, LoginPrompt, LoginState } from "./contract.ts";
import { PluginError, invalid } from "@alex/app/v1";
import type { ProviderService } from "./service.js";

/** Why a sign-in ended when its flows closed: Alex reloaded this plugin, restarted, or stopped. */
const UPDATED = "Sign-in was cancelled because Alex updated. Start it again.";
function httpsUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}
/** Copy only the public fields of each event; never forward the SDK object. */
function toWire(event: AuthEvent): LoginEvent {
  switch (event.type) {
    case "info":
      return {
        type: "info",
        message: event.message,
        ...(event.links
          ? {
              links: event.links
                .filter((link) => httpsUrl(link.url))
                .map(({ url, label }) => ({
                  url,
                  ...(label !== undefined ? { label } : {}),
                })),
            }
          : {}),
      };
    case "auth_url":
      return {
        type: "auth_url",
        url: event.url,
        ...(event.instructions !== undefined
          ? { instructions: event.instructions }
          : {}),
      };
    case "device_code":
      return {
        type: "device_code",
        userCode: event.userCode,
        verificationUri: event.verificationUri,
        ...(event.expiresInSeconds !== undefined
          ? { expiresInSeconds: event.expiresInSeconds }
          : {}),
      };
    case "progress":
      return { type: "progress", message: event.message };
  }
}
function toWirePrompt(p: AuthPrompt): LoginPrompt {
  const id = randomUUID();
  if (p.type === "select")
    return {
      id,
      type: "select",
      message: p.message,
      options: p.options.map(({ id, label, description }) => ({
        id,
        label,
        ...(description !== undefined ? { description } : {}),
      })),
    };
  return {
    id,
    type: p.type,
    message: p.message,
    ...(p.placeholder !== undefined ? { placeholder: p.placeholder } : {}),
  };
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
  meta: {
    getMeta(key: string): Promise<string | undefined>;
    setMeta(key: string, value: string): Promise<void>;
  },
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
  /** For public API calls; internal callbacks hold their `Login` directly. */
  function get(id: string) {
    const login = logins.get(id);
    if (!login) throw new PluginError("login_not_found", UPDATED);
    return login;
  }
  function publish(id: string, login: Login) {
    events.emit(id, login.state);
  }
  function finish(id: string, login: Login, state: LoginState) {
    if (login.state.status !== "running") return;
    login.state = state;
    clearTimeout(login.expiry);
    login.removal = setTimeout(() => {
      logins.delete(id);
      events.removeAllListeners(id);
    }, 60_000);
    login.removal.unref();
    publish(id, login);
  }
  function cancelLogin(id: string, login: Login) {
    if (login.state.status !== "running") return;
    finish(id, login, { status: "cancelled" });
    login.controller.abort();
  }
  function cancel(id: string) {
    cancelLogin(id, get(id));
  }
  function notify(id: string, login: Login, event: AuthEvent) {
    if (login.state.status !== "running") return;
    if (
      (event.type === "auth_url" && !httpsUrl(event.url)) ||
      (event.type === "device_code" && !httpsUrl(event.verificationUri))
    ) {
      finish(id, login, { status: "failed", message: "Unexpected login URL" });
      login.controller.abort();
      throw new Error("Unexpected login URL");
    }
    const wire = toWire(event);
    // Flows may repeat a notice (e.g. on retry); show each one once.
    const key = JSON.stringify(wire);
    if (login.state.events.some((e) => JSON.stringify(e) === key)) return;
    login.state = {
      ...login.state,
      events: [...login.state.events.slice(-99), wire],
    };
    publish(id, login);
  }
  function prompt(id: string, login: Login, p: AuthPrompt): Promise<string> {
    const signal = p.signal
      ? AbortSignal.any([login.controller.signal, p.signal])
      : login.controller.signal;
    signal.throwIfAborted();
    const wire = toWirePrompt(p);
    return new Promise((resolve, reject) => {
      function clear() {
        signal.removeEventListener("abort", abort);
        delete login.pending;
        if (login.state.status === "running") {
          const { prompt: _prompt, ...state } = login.state;
          login.state = state;
          publish(id, login);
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
        publish(id, login);
      }
    });
  }
  return {
    async start(providerId: string) {
      const provider = providers.provider(providerId);
      if (!provider.auth.oauth)
        throw invalid("args", "This provider does not support sign-in");
      const previous = [...logins.entries()].filter(
        ([, l]) => l.providerId === providerId,
      );
      for (const [id, l] of previous) cancelLogin(id, l);

      const id = randomUUID();
      const controller = new AbortController();
      const login: Login = {
        providerId,
        controller,
        state: { status: "running", events: [] },
        expiry: setTimeout(() => cancelLogin(id, login), 10 * 60_000),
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
              notify: (e) => notify(id, login, e),
              prompt: (p) => prompt(id, login, p),
            },
            { getDeviceId: () => device, agentName: "alex" },
          );
          await providers.refresh();
          finish(id, login, {
            status: "done",
            provider: await providers.status(providerId),
          });
        } catch {
          finish(
            id,
            login,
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
        throw new PluginError("prompt_not_found", "This prompt has ended");
      const p = login.state.prompt;
      if (p?.type === "select" && !p.options.some((o) => o.id === value))
        throw invalid("args", "Choose a sign-in option");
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
        finish(id, login, { status: "failed", message: UPDATED });
        login.controller.abort();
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
