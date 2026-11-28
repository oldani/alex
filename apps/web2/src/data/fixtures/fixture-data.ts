import { PluginError } from "@earendil-works/chord";
import type { CatalogRow } from "@plugins/conversations/contract";
import type { FileDiff, Side, Stage } from "@plugins/files/contract";
import type { LoginState } from "@plugins/providers/contract";
import { createMemo, createStore, snapshot } from "solid-js";
import type { Connection } from "@/lib/chord/connection";
import type { AppData } from "../app-data";
import {
  targetKey,
  type CheckoutData,
  type CheckoutFiles,
  type CheckoutTarget,
} from "../checkout";
import { listing, prototypeFixtures, type Fixtures } from "./prototype";

export type FixtureState = Fixtures & {
  connection: Connection;
  logins: Record<string, LoginState>;
};

type Handler = (...args: never[]) => unknown;

/** What a test does with fixture data: read the calls, answer them its own way, and push server changes. */
export type FixtureControl = {
  state: FixtureState;
  /** Changes the fixtures, as a server push would. */
  update(change: (state: FixtureState) => void): void;
  /** The arguments of each call to `method` (like `"starts.create"`), oldest first. */
  calls(method: string): unknown[][];
  /** Answers calls to `method` with `handler` instead of the fixture's own behavior, until cleared. */
  answer(method: string, handler: Handler | undefined): void;
};

export type FixtureData = AppData & { fx: FixtureControl };

const copy = <T>(value: T): T => structuredClone(snapshot(value));

function side(text: string | undefined): Side {
  return text === undefined ? { kind: "missing" } : { kind: "text", text };
}

/** AppData over fixtures: every method answers at once unless a test answers it, and watchables are store reads. */
export function createFixtureData(
  fixtures: Fixtures = prototypeFixtures(),
): FixtureData {
  const [state, setState] = createStore<FixtureState>({
    ...fixtures,
    connection: { kind: "connected" },
    logins: {},
  });
  const log = new Map<string, unknown[][]>();
  const handlers = new Map<string, Handler>();

  function method<A extends unknown[], R>(
    name: string,
    own: (...args: A) => R | Promise<R>,
  ): (...args: A) => Promise<R> {
    return async (...args: A) => {
      log.set(name, [...(log.get(name) ?? []), args]);
      // A server answers later, outside the caller's transaction.
      await Promise.resolve();
      const handler = handlers.get(name) as
        | ((...args: A) => R | Promise<R>)
        | undefined;
      return handler ? handler(...args) : own(...args);
    };
  }
  const update = (change: (state: FixtureState) => void) => setState(change);
  /** What the fake server reads: a plain copy, since a server call tracks nothing. */
  const server = () => snapshot(state) as FixtureState;

  const notFound = (what: string) =>
    new PluginError("project_not_found", `${what} not found`);

  const checkout: CheckoutData = {
    useFiles(target): CheckoutFiles {
      /**
       * The fixture folder a target reads, as the server resolves it: a conversation with a worktree has its own, and
       * one in its project's folder reads that folder.
       */
      const resolve = (value: CheckoutTarget, from: FixtureState) => {
        const key = targetKey(value);
        if (from.checkouts[key] || "project" in value) return key;
        const row = from.rows.find((r) => r.id === value.conversation);
        return row?.projectId ? `project:${row.projectId}` : key;
      };
      const current = createMemo(() => {
        const value = target();
        return value ? state.checkouts[resolve(value, state)] : undefined;
      });
      const project = () => {
        const value = target();
        if (!value) throw notFound("Checkout");
        return resolve(value, server());
      };
      const projectId = () => {
        const value = target();
        if (!value || !("project" in value))
          throw new Error("A conversation's folder stays on its branch.");
        return value.project;
      };
      const edit = (change: (c: Fixtures["checkouts"][string]) => void) =>
        update((s) => {
          const c = s.checkouts[project()];
          if (!c) return;
          change(c);
          c.revision += 1;
        });
      const own = (name: string) => `checkout.${name}`;
      return {
        repo: () => current()?.repo,
        revision: () => current()?.revision,
        changes: () => current()?.changes,
        staged: () =>
          current()?.changes.filter((change) => change.staged !== null).length,
        truncated: () => current()?.truncated,
        files: method(own("files"), () => ({
          paths: copy(server().checkouts[project()]?.paths ?? []),
          truncated: false,
        })),
        read: method(own("read"), (path: string) =>
          side(server().checkouts[project()]?.disk[path]),
        ),
        diff: method(
          own("diff"),
          (input: { path: string; commit?: string; stage?: Stage }) => {
            const c = server().checkouts[project()];
            if (!c) throw notFound("Checkout");
            const [from, to] =
              input.stage === "staged"
                ? [c.head, c.index]
                : input.stage === "unstaged"
                  ? [c.index, c.disk]
                  : [c.head, c.disk];
            return {
              path: input.path,
              old: side(from[input.path]),
              new: side(to[input.path]),
            } satisfies FileDiff;
          },
        ),
        log: method(own("log"), (input: { skip: number; limit: number }) => {
          const commits = server().checkouts[project()]?.commits ?? [];
          return {
            commits: copy(commits.slice(input.skip, input.skip + input.limit)),
            more: commits.length > input.skip + input.limit,
          };
        }),
        commit: method(own("commit"), (hash: string) => {
          const detail = server().checkouts[project()]?.details[hash];
          if (!detail)
            throw new PluginError("commit_not_found", "Commit not found");
          return copy(detail);
        }),
        stage: method(own("stage"), (paths: readonly string[]) =>
          edit((c) => {
            for (const change of c.changes)
              if (paths.includes(change.path) && change.unstaged !== null) {
                change.staged =
                  change.unstaged === "untracked" ? "added" : change.unstaged;
                change.unstaged = null;
                const text = c.disk[change.path];
                if (text === undefined) delete c.index[change.path];
                else c.index[change.path] = text;
              }
          }),
        ),
        unstage: method(own("unstage"), (paths: readonly string[]) =>
          edit((c) => {
            for (const change of c.changes)
              if (paths.includes(change.path) && change.staged !== null) {
                change.unstaged = change.unstaged ?? change.staged;
                change.staged = null;
                const text = c.head[change.path];
                if (text === undefined) delete c.index[change.path];
                else c.index[change.path] = text;
              }
          }),
        ),
        discard: method(own("discard"), (paths: readonly string[]) =>
          edit((c) => {
            for (const change of c.changes)
              if (paths.includes(change.path)) {
                change.unstaged = null;
                const text = c.index[change.path];
                if (text === undefined) delete c.disk[change.path];
                else c.disk[change.path] = text;
              }
            c.changes = c.changes.filter(
              (change) => change.staged !== null || change.unstaged !== null,
            );
          }),
        ),
        createCommit: method(
          own("createCommit"),
          (input: { message: string; all: boolean }) => {
            const hash = (Date.now().toString(16) + "0".repeat(40)).slice(
              0,
              40,
            );
            edit((c) => {
              if (input.all) Object.assign(c.index, c.disk);
              Object.assign(c.head, c.index);
              c.changes = input.all
                ? []
                : c.changes
                    .filter((change) => change.unstaged !== null)
                    .map((change) => ({ ...change, staged: null }));
              const [subject = ""] = input.message.split("\n");
              c.commits.unshift({
                hash,
                short: hash.slice(0, 7),
                author: "Ordanis",
                time: Date.now(),
                subject,
              });
              c.details[hash] = {
                hash,
                author: "Ordanis",
                time: Date.now(),
                message: input.message,
                files: [],
                truncated: false,
              };
            });
            return { hash };
          },
        ),
        switchBranch: method(own("switchBranch"), (name: string) => {
          const branches = server().branches[projectId()];
          if (branches?.elsewhere.includes(name))
            throw new PluginError(
              "checkout_failed",
              `${name} is checked out in another worktree.`,
            );
          update((s) => {
            const c = s.checkouts[project()];
            if (c?.repo) c.repo.branch = name;
            const b = s.branches[projectId()];
            if (b) b.current = name;
          });
        }),
        refresh: method(own("refresh"), () => edit(() => {})),
      };
    },
  };

  const rowsById = createMemo(
    () => new Map(state.rows.map((row) => [row.id, row] as const)),
  );

  return {
    fx: {
      state,
      update,
      calls: (name) => log.get(name) ?? [],
      answer: (name, handler) =>
        handler ? handlers.set(name, handler) : handlers.delete(name),
    },
    connection: () => state.connection,
    projects: {
      projects: () => state.projects,
      add: method("projects.add", (path: string) => {
        const display = path.replace(/\/+$/, "");
        const existing = server().projects.find(
          (p) => p.displayPath === display || p.path === display,
        );
        if (existing)
          throw new PluginError("project_exists", "Already added", {
            projectId: existing.id,
          });
        const name = display.split("/").pop() ?? display;
        const entry = listing(server().folders, display);
        const added = {
          id: `${name}-${server().projects.length + 1}`,
          name,
          path: entry.path,
          displayPath: entry.displayPath,
          kind: "git" as const,
          missing: false,
          lastUsedAt: null,
        };
        update((s) => {
          s.projects.push(added);
        });
        return added;
      }),
      rename: method("projects.rename", (id: string, name: string) => {
        update((s) => {
          const p = s.projects.find((p) => p.id === id);
          if (p) p.name = name;
        });
        const p = server().projects.find((p) => p.id === id);
        if (!p) throw notFound("Project");
        return copy(p);
      }),
      remove: method("projects.remove", (id: string) =>
        update((s) => {
          s.projects = s.projects.filter((p) => p.id !== id);
        }),
      ),
      touch: method("projects.touch", (id: string) =>
        update((s) => {
          const p = s.projects.find((p) => p.id === id);
          if (p) p.lastUsedAt = Date.now();
        }),
      ),
      branches: method("projects.branches", (id: string) => {
        const branches = server().branches[id];
        if (!branches) throw new PluginError("not_git", "Not a git folder");
        return copy(branches);
      }),
      directories: method("projects.directories", (path: string | undefined) =>
        listing(copy(server().folders), path),
      ),
    },
    conversations: {
      list: () => ({ rows: state.rows, moreAfter: state.older.length > 0 }),
      loadOlder: method("conversations.loadOlder", () =>
        update((s) => {
          s.rows.push(...s.older.splice(0, 50));
        }),
      ),
      statuses: () => state.statuses,
      useRow: (id) => () => {
        const value = id();
        return value === undefined
          ? undefined
          : (rowsById().get(value) ?? null);
      },
    },
    starts: {
      create: method("starts.create", (input) => {
        if (!server().rows.some((row) => row.id === input.id))
          update((s) => {
            const now = Date.now();
            const title =
              typeof input.content === "string"
                ? input.content
                : "New conversation";
            const row: CatalogRow = {
              id: input.id,
              title: (title.split("\n")[0] ?? "").slice(0, 80),
              titleSource: "auto",
              settled: false,
              model: input.model,
              thinking: input.thinking,
              cwd: "",
              projectId: input.projectId,
              scratch: input.projectId === null,
              createdAt: now,
              updatedAt: now,
              lastAnswer: 0,
              readThrough: 0,
            };
            s.rows.unshift(row);
            s.statuses[input.id] = { running: true, working: true };
          });
        return { conversationId: input.id };
      }),
    },
    providers: {
      models: () => state.models,
      statuses: () => state.providers,
      setApiKey: method("providers.setApiKey", (provider: string) =>
        update((s) => {
          const p = s.providers.find((p) => p.id === provider);
          if (p) p.stored = "api_key";
        }),
      ),
      logout: method("providers.logout", (provider: string) =>
        update((s) => {
          const p = s.providers.find((p) => p.id === provider);
          if (p) delete p.stored;
        }),
      ),
      startLogin: method("providers.startLogin", (provider: string) => {
        const id = `login-${provider}`;
        update((s) => {
          s.logins[id] = {
            status: "running",
            events: [
              {
                type: "auth_url",
                url: `https://example.com/${provider}/authorize`,
              },
            ],
            prompt: {
              id: "code",
              type: "manual_code",
              message: "Paste the code from the sign-in page",
            },
          };
        });
        return { id };
      }),
      setEnabledModels: method(
        "providers.setEnabledModels",
        (provider: string, modelIds: readonly string[] | null) =>
          update((s) => {
            for (const m of s.models)
              if (m.provider === provider)
                m.enabled = modelIds === null || modelIds.includes(m.id);
          }),
      ),
      refreshModels: method("providers.refreshModels", () => ({
        failed: [] as string[],
      })),
      useLogin: (id) => ({
        value: () => {
          const value = id();
          return value ? state.logins[value] : undefined;
        },
        answer: method("login.answer", () => {
          const value = id();
          if (!value) return;
          update((s) => {
            const provider = s.providers.find((p) => value.endsWith(p.id));
            s.logins[value] = provider
              ? { status: "done", provider: copy(provider) }
              : { status: "failed", message: "Sign-in failed" };
          });
        }),
        cancel: method("login.cancel", () => {
          const value = id();
          if (value)
            update((s) => {
              s.logins[value] = { status: "cancelled" };
            });
        }),
      }),
    },
    settings: {
      values: () => state.settings,
      set: method("settings.set", (change) =>
        update((s) => {
          (s.settings as Record<string, unknown>)[change.key] = change.value;
        }),
      ),
    },
    checkout,
    worktrees: {
      worktrees: () => state.worktrees,
      status: method("worktrees.status", () => ({
        changes: 0,
        ignored: 0,
        uniqueCommits: 0,
        head: null,
      })),
      remove: method(
        "worktrees.remove",
        (input: { id: string; deleteBranch: boolean }) => {
          update((s) => {
            s.worktrees = s.worktrees.filter((w) => w.id !== input.id);
          });
          return { branchDeleted: input.deleteBranch };
        },
      ),
    },
    devices: {
      devices: () => state.devices,
      current: () => state.currentDevice,
      localOnly: () => state.localOnly,
      addLink: method("devices.addLink", (origin: string) => ({
        url: `${origin}/owner#fixture-link`,
        expires: Date.now() + 10 * 60_000,
      })),
      rename: method("devices.rename", (id: string, label: string) =>
        update((s) => {
          const d = s.devices.find((d) => d.id === id);
          if (d) d.label = label;
        }),
      ),
      signOut: method("devices.signOut", (id: string) =>
        update((s) => {
          s.devices = s.devices.filter((d) => d.id !== id);
        }),
      ),
      signOutAll: method("devices.signOutAll", () =>
        update((s) => {
          s.devices = [];
        }),
      ),
    },
  };
}
