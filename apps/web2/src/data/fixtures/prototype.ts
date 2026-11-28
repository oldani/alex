import type { CatalogRow } from "@plugins/conversations/contract";
import type {
  CommitDetail,
  CommitSummary,
  WorkingChange,
} from "@plugins/files/contract";
import type {
  DirectoryListing,
  Project,
  ProjectBranches,
} from "@plugins/projects/contract";
import type { ModelInfo, ProviderStatus } from "@plugins/providers/contract";
import { defaults, type SettingsValues } from "@plugins/settings/contract";
import type { ConversationWorkerStatus } from "@plugins/status/contract";
import type { Worktree } from "@plugins/worktrees/contract";
import type { ThinkingLevel } from "@plugins/settings/contract";
import type { DeviceInfo } from "../devices";

const MINUTE = 60_000;
const HOME = "/Users/owner";

/** One project's checkout as fixtures keep it: git state, files with their old and new text, and the log. */
export type CheckoutFixture = {
  repo: { branch: string | null; head: string | null } | null;
  revision: number;
  changes: WorkingChange[];
  truncated: boolean;
  paths: string[];
  /** Text at HEAD, in the index and on disk; a missing key is a missing side. */
  head: Record<string, string>;
  index: Record<string, string>;
  disk: Record<string, string>;
  commits: CommitSummary[];
  details: Record<string, CommitDetail>;
};

export type Fixtures = {
  now: number;
  projects: Project[];
  rows: CatalogRow[];
  /** Rows `loadOlder` adds, 50 at a time. */
  older: CatalogRow[];
  statuses: Record<string, ConversationWorkerStatus>;
  models: ModelInfo[];
  providers: ProviderStatus[];
  settings: SettingsValues;
  checkouts: Record<string, CheckoutFixture>;
  branches: Record<string, ProjectBranches>;
  folders: Record<string, { name: string; git?: boolean; hidden?: boolean }[]>;
  worktrees: Worktree[];
  devices: DeviceInfo[];
  currentDevice: string;
  localOnly: boolean;
};

const project = (
  id: string,
  path: string,
  lastUsed: number | null,
  now: number,
): Project => ({
  id,
  name: id,
  path: `${HOME}/${path}`,
  displayPath: `~/${path}`,
  kind: "git",
  missing: false,
  lastUsedAt: lastUsed === null ? null : now - lastUsed * MINUTE,
});

const levels = (...list: ThinkingLevel[]) => list;
const model = (
  provider: string,
  providerName: string,
  id: string,
  name: string,
  thinkingLevels: ThinkingLevel[],
): ModelInfo => ({
  provider,
  providerName,
  id,
  name,
  contextWindow: 200_000,
  reasoning: thinkingLevels.some((level) => level !== "off"),
  thinkingLevels,
  input: ["text", "image"],
  enabled: true,
});

let sequence = 0;
/** Conversation IDs (UUIDv7) in a fixed order, so tests can name rows. */
export const fixtureId = (n: number) =>
  `0190f000-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

function row(
  now: number,
  projectId: string | null,
  title: string,
  ago: number,
  options: { settled?: boolean; unread?: boolean } = {},
): CatalogRow {
  const id = fixtureId(++sequence);
  const updatedAt = now - ago * MINUTE;
  return {
    id,
    title,
    titleSource: "auto",
    settled: options.settled ?? false,
    model: { provider: "anthropic", modelId: "claude-opus-5.5" },
    thinking: "high",
    cwd: projectId
      ? `${HOME}/Documents/repos/${projectId}`
      : `${HOME}/.alex/scratch/${id}`,
    projectId,
    scratch: projectId === null,
    createdAt: updatedAt - 30 * MINUTE,
    updatedAt,
    lastAnswer: options.unread === false ? 1 : 2,
    readThrough: options.unread === false ? 2 : 1,
  };
}

/** Builds `old`, index and disk texts from unified hunks: `-` lines are old only, `+` new only. */
function sides(lines: string[]) {
  const old: string[] = [];
  const next: string[] = [];
  for (const line of lines) {
    const sign = line[0];
    const text = line.slice(1);
    if (sign !== "+") old.push(text);
    if (sign !== "-") next.push(text);
  }
  return { old: `${old.join("\n")}\n`, next: `${next.join("\n")}\n` };
}

const INDEX_CSS = sides([
  " :root {",
  "   --radius: 0.625rem;",
  "-  --background: oklch(1 0 0);",
  "-  --foreground: oklch(0.141 0.005 285.823);",
  "+  --background: oklch(0.16 0.03 265);",
  "+  --foreground: oklch(0.95 0.02 265);",
  "   --card: var(--background);",
  "-  --primary: oklch(0.511 0.096 186.391);",
  "+  --primary: oklch(0.66 0.19 262);",
  "   --ring: var(--primary);",
  " }",
]);
const PALETTE = [
  "/** Reef: Tide’s blue family, flat and flush. */",
  "export const reef = {",
  '  background: "oklch(0.16 0.03 265)",',
  '  sidebar: "oklch(0.18 0.03 265)",',
  '  accent: "oklch(0.66 0.19 262)",',
  "} as const;",
  "",
].join("\n");
const COMPOSER = sides([
  "   return (",
  '-    <div className="rounded-3xl border bg-card p-3 shadow-lg">',
  '+    <div className="composer border bg-card shadow-sm focus-within:border-primary">',
  "       <ComposerInput",
  "         ref={input}",
  "-        rows={2}",
  "+        rows={3}",
  "         placeholder={placeholderFor(project)}",
  "       />",
]);
const SIDEBAR = sides([
  "   return (",
  "     <Sidebar>",
  "-      <SidebarHeader>",
  "-        <SearchInput value={query} onChange={setQuery} />",
  "-      </SidebarHeader>",
  "       <SidebarContent>",
]);
const ARCHITECTURE = sides([
  " The web app is a Vite + React client.",
  "-Colors come from shadcn defaults.",
  "+Theme tokens live in `apps/web/src/lib/palette.ts`.",
]);

function alexCheckout(now: number): CheckoutFixture {
  const commit = (
    hash: string,
    subject: string,
    author: string,
    ago: number,
    files: { path: string; status: "added" | "modified" }[],
    body = "",
  ) => ({
    summary: {
      hash: hash.padEnd(40, "0"),
      short: hash,
      author,
      time: now - ago * MINUTE,
      subject,
    },
    detail: {
      hash: hash.padEnd(40, "0"),
      author,
      time: now - ago * MINUTE,
      message: body ? `${subject}\n\n${body}` : subject,
      files,
      truncated: false,
    },
  });
  const log = [
    commit(
      "a41c9e2",
      "Add palette tokens for the new theme",
      "Ordanis",
      18,
      [
        { path: "apps/web/src/lib/palette.ts", status: "added" },
        { path: "apps/web/src/index.css", status: "modified" },
      ],
      "Background, surfaces, lines and the accent come from one module.\nindex.css maps them to shadcn’s variables.",
    ),
    commit("7d03b18", "Move composer radius into a token", "Ordanis", 60, [
      { path: "apps/web/src/components/composer.tsx", status: "modified" },
    ]),
    commit("e92f4a0", "Say “conversation” in sidebar copy", "Ordanis", 180, [
      {
        path: "apps/web/src/components/conversation-sidebar.tsx",
        status: "modified",
      },
    ]),
    commit("3b6c1d7", "Reset search index on schema bump", "Ordanis", 1440, [
      { path: "apps/backend/src/registry.ts", status: "modified" },
    ]),
  ];
  const paths = [
    "AGENTS.md",
    "README.md",
    "package.json",
    "apps/backend/plugins/chat/contract.ts",
    "apps/backend/plugins/chat/index.ts",
    "apps/backend/plugins/settings/contract.ts",
    "apps/backend/src/host.ts",
    "apps/backend/src/registry.ts",
    "apps/web/package.json",
    "apps/web/src/App.tsx",
    "apps/web/src/index.css",
    "apps/web/src/components/composer.tsx",
    "apps/web/src/components/conversation-sidebar.tsx",
    "apps/web/src/components/side-panel.tsx",
    "apps/web/src/lib/outbox.ts",
    "apps/web/src/lib/palette.ts",
    "docs/architecture.md",
    "docs/storage.md",
  ];
  return {
    repo: { branch: "main", head: "a41c9e2".padEnd(40, "0") },
    revision: 1,
    truncated: false,
    paths,
    changes: [
      {
        path: "apps/web/src/index.css",
        status: "modified",
        staged: "modified",
        unstaged: null,
      },
      {
        path: "apps/web/src/lib/palette.ts",
        status: "added",
        staged: "added",
        unstaged: null,
      },
      {
        path: "apps/web/src/components/composer.tsx",
        status: "modified",
        staged: "modified",
        unstaged: "modified",
      },
      {
        path: "apps/web/src/components/conversation-sidebar.tsx",
        status: "modified",
        staged: null,
        unstaged: "modified",
      },
      {
        path: "docs/architecture.md",
        status: "modified",
        staged: null,
        unstaged: "modified",
      },
    ],
    head: {
      "apps/web/src/index.css": INDEX_CSS.old,
      "apps/web/src/components/composer.tsx": COMPOSER.old,
      "apps/web/src/components/conversation-sidebar.tsx": SIDEBAR.old,
      "docs/architecture.md": ARCHITECTURE.old,
      "README.md": "# alex\n\nA coding agent harness.\n",
    },
    index: {
      "apps/web/src/index.css": INDEX_CSS.next,
      "apps/web/src/lib/palette.ts": PALETTE,
      "apps/web/src/components/composer.tsx": COMPOSER.next.replace(
        "rows={3}",
        "rows={2}",
      ),
      "apps/web/src/components/conversation-sidebar.tsx": SIDEBAR.old,
      "docs/architecture.md": ARCHITECTURE.old,
      "README.md": "# alex\n\nA coding agent harness.\n",
    },
    disk: {
      "apps/web/src/index.css": INDEX_CSS.next,
      "apps/web/src/lib/palette.ts": PALETTE,
      "apps/web/src/components/composer.tsx": COMPOSER.next,
      "apps/web/src/components/conversation-sidebar.tsx": SIDEBAR.next,
      "docs/architecture.md": ARCHITECTURE.next,
      "README.md": "# alex\n\nA coding agent harness.\n",
    },
    commits: log.map((entry) => entry.summary),
    details: Object.fromEntries(
      log.map((entry) => [entry.summary.hash, entry.detail]),
    ),
  };
}

const cleanCheckout = (branch: string, paths: string[]): CheckoutFixture => ({
  repo: { branch, head: "1f2e3d4".padEnd(40, "0") },
  revision: 1,
  truncated: false,
  paths,
  changes: [],
  head: {},
  index: {},
  disk: {},
  commits: [],
  details: {},
});

/** The prototype's data, retyped as the contracts' types. */
export function prototypeFixtures(now = Date.now()): Fixtures {
  sequence = 0;
  const testFlight = row(now, "sofi", "Set up and run Sofi for TestFlight", 4);
  const chatMeta = row(now, "alex", "Migrate ChatMeta to version 4", 12);
  const resources = row(now, "alex", "Split resources panel into tabs", 3);
  const fauxGate = row(now, "pi", "Port faux provider gate to 1.6.1", 9);
  const rows = [
    testFlight,
    chatMeta,
    resources,
    fauxGate,
    row(now, "alex", "Fix composer focus after send", 120, {
      settled: true,
      unread: false,
    }),
    row(now, "alex", "Add worktree cleanup on settle", 300, {
      settled: true,
      unread: false,
    }),
    row(now, "rex", "Pane resize jumps on split", 1440, {
      settled: true,
      unread: false,
    }),
    row(now, "sofi", "Wire push notifications for builds", 1500, {
      settled: true,
      unread: false,
    }),
    row(now, "alex", "Document storage migrations", 2880, {
      settled: true,
      unread: false,
    }),
    row(now, "pi", "Faux provider streaming gate", 3000, {
      settled: true,
      unread: false,
    }),
    row(now, "alex", "Hands-free dock countdown", 4320, {
      settled: true,
      unread: false,
    }),
    row(now, "rex", "Restore sessions after a crash", 5760, {
      settled: true,
      unread: false,
    }),
  ];
  const older = [
    row(now, "alex", "Say “conversation” in UI copy", 7200, {
      settled: true,
      unread: false,
    }),
    row(now, "sofi", "Fastlane match certificates", 8640, {
      settled: true,
      unread: false,
    }),
    row(now, "alex", "Reset search index on schema bump", 10080, {
      settled: true,
      unread: false,
    }),
  ];
  const working: ConversationWorkerStatus = { running: true, working: true };
  return {
    now,
    projects: [
      project("alex", "Documents/repos/alex", 5, now),
      project("sofi", "Documents/repos/sofi", 30, now),
      project("pi", "Documents/repos/pi", 120, now),
      project("rex", "code/rex", null, now),
    ],
    rows: rows.toSorted((a, b) => b.updatedAt - a.updatedAt),
    older,
    statuses: {
      [resources.id]: working,
      [fauxGate.id]: working,
    },
    models: [
      model(
        "anthropic",
        "Anthropic",
        "claude-opus-5.5",
        "Claude Opus 5.5",
        levels("off", "low", "medium", "high", "xhigh"),
      ),
      model(
        "anthropic",
        "Anthropic",
        "claude-sonnet-5",
        "Claude Sonnet 5",
        levels("off", "low", "medium", "high"),
      ),
      model(
        "anthropic",
        "Anthropic",
        "claude-haiku-5",
        "Claude Haiku 5",
        levels("off"),
      ),
      model(
        "openai",
        "OpenAI",
        "gpt-6",
        "GPT-6",
        levels("off", "minimal", "low", "medium", "high"),
      ),
      model(
        "openai",
        "OpenAI",
        "gpt-6-mini",
        "GPT-6 mini",
        levels("off", "low", "medium", "high"),
      ),
      model(
        "google",
        "Google",
        "gemini-3.5-pro",
        "Gemini 3.5 Pro",
        levels("off", "low", "high"),
      ),
    ],
    providers: [
      {
        id: "anthropic",
        name: "Anthropic",
        methods: [
          { type: "oauth", name: "Claude Pro or Max", subscription: true },
          { type: "api_key", name: "API key" },
        ],
        stored: "oauth",
      },
      {
        id: "openai",
        name: "OpenAI",
        methods: [{ type: "api_key", name: "API key" }],
        stored: "api_key",
      },
      {
        id: "google",
        name: "Google",
        methods: [{ type: "api_key", name: "API key" }],
        stored: "api_key",
      },
    ],
    settings: {
      ...defaults,
      defaultModel: { provider: "anthropic", modelId: "claude-opus-5.5" },
      defaultThinking: "high",
    },
    checkouts: {
      "project:alex": alexCheckout(now),
      // ChatMeta works in its own worktree: other files and changes than the project's checkout.
      [`conversation:${chatMeta.id}`]: {
        ...cleanCheckout(`alex/${chatMeta.id.replaceAll("-", "").slice(-8)}`, [
          "apps/backend/plugins/chat/meta.ts",
          "docs/storage.md",
        ]),
        changes: [
          {
            path: "apps/backend/plugins/chat/meta.ts",
            status: "modified",
            staged: null,
            unstaged: "modified",
          },
        ],
        head: {
          "apps/backend/plugins/chat/meta.ts": "export const version = 3;\n",
        },
        index: {
          "apps/backend/plugins/chat/meta.ts": "export const version = 3;\n",
        },
        disk: {
          "apps/backend/plugins/chat/meta.ts": "export const version = 4;\n",
        },
      },
      "project:sofi": cleanCheckout("main", [
        "README.md",
        "package.json",
        "src/api.ts",
        "src/app.tsx",
      ]),
      "project:pi": cleanCheckout("main", [
        "LICENSE",
        "package.json",
        "apps/p2/main.ts",
      ]),
      "project:rex": cleanCheckout("main", [
        "Cargo.toml",
        "README.md",
        "src/main.rs",
        "src/pane.rs",
      ]),
    },
    branches: {
      alex: {
        current: "main",
        local: [
          "main",
          "feat/new-palette",
          "fix/outbox-retry",
          "docs/storage-inventory",
        ],
        remote: ["origin/main", "origin/chore/pi-1.6.1"],
        elsewhere: ["fix/outbox-retry"],
      },
      sofi: {
        current: "main",
        local: ["main", "release/testflight"],
        remote: ["origin/main"],
        elsewhere: [],
      },
      pi: {
        current: "main",
        local: ["main"],
        remote: ["origin/main"],
        elsewhere: [],
      },
      rex: {
        current: "main",
        local: ["main", "dev"],
        remote: [],
        elsewhere: [],
      },
    },
    folders: {
      "~": [
        { name: "Desktop" },
        { name: "Documents" },
        { name: "Downloads" },
        { name: "code" },
        { name: ".config", hidden: true },
        { name: ".ssh", hidden: true },
      ],
      "~/Documents": [{ name: "notes" }, { name: "repos" }],
      "~/Documents/repos": [
        { name: "alex", git: true },
        { name: "dotfiles", git: true },
        { name: "nova", git: true },
        { name: "pi", git: true },
        { name: "playground" },
        { name: "sofi", git: true },
      ],
      "~/Documents/repos/nova": [{ name: "docs" }, { name: "src" }],
      "~/code": [{ name: "rex", git: true }, { name: "scratch" }],
    },
    worktrees: [
      {
        id: chatMeta.id,
        projectId: "alex",
        path: `${HOME}/.alex/worktrees/${chatMeta.id}`,
        displayPath: `~/.alex/worktrees/${chatMeta.id.slice(-8)}`,
        branch: `alex/${chatMeta.id.replaceAll("-", "").slice(-8)}`,
        base: "main",
        state: "ready",
        missing: false,
        createdAt: now - 60 * MINUTE,
      },
    ],
    devices: [
      {
        id: "device-mac",
        label: "MacBook Pro",
        created: now - 30 * 1440 * MINUTE,
        lastUsed: now,
      },
      {
        id: "device-phone",
        label: "iPhone",
        created: now - 10 * 1440 * MINUTE,
        lastUsed: now - 120 * MINUTE,
      },
    ],
    currentDevice: "device-mac",
    localOnly: false,
  };
}

/** A listing in the fixtures' folders, as `Projects.directories` answers it. */
export function listing(
  folders: Fixtures["folders"],
  path: string | undefined,
): DirectoryListing {
  const tilde = path?.startsWith(HOME) ? `~${path.slice(HOME.length)}` : path;
  const display =
    !tilde || tilde === "~" || tilde === "~/" ? "~" : tilde.replace(/\/+$/, "");
  const parent =
    display === "~" ? null : display.slice(0, display.lastIndexOf("/")) || "~";
  const entries = folders[display] ?? [];
  const absolute = (p: string) => p.replace(/^~/, HOME);
  return {
    path: absolute(display),
    displayPath: display,
    parent: parent && absolute(parent),
    home: HOME,
    truncated: false,
    entries: entries.map((entry) => ({
      name: entry.name,
      path: absolute(`${display}/${entry.name}`),
      hidden: entry.hidden ?? false,
      isGitRoot: entry.git ?? false,
    })),
  };
}
