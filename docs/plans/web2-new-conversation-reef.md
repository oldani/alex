# Plan: the Reef new-conversation screen in `apps/web2`

Build the screen drawn in
[`docs/prototypes/new-conversation-reef.html`](../prototypes/new-conversation-reef.html)
as a Solid 2 app in `apps/web2`. Style it to [`DESIGN.md`](../../DESIGN.md)
and connect it to the real Alex backend over Chord.

- **web2 is a new interface built toward feature parity with `apps/web`.**
  Alex keeps serving `apps/web`. Owners who want web2 run it separately and
  point it at the same backend (§11).
- Where the prototype and DESIGN.md disagree, **DESIGN.md wins**. The
  prototype says _what_ exists and _how it behaves_; DESIGN.md says _how it
  looks and moves_.
- Where the prototype and the backend disagree, **the backend wins**. The
  prototype's data is invented. §8 lists what was removed or deferred.

## 0. Read first

1. `AGENTS.md`: the rules for commits, format, docs, tests and stored data.
2. `docs/architecture.md`:
   - the catalog and sidebar paging
   - the worktree and Git branch pickers
   - Enter and Shift+Enter in the composer, on desktop and touch
3. `apps/web/README.md` § "Rules that are easy to break". The sidebar must
   never start a worker, and the page holds `Chat` only for an open
   conversation, never for a draft.
4. `apps/web2/AGENTS.md`, the Solid 2 primer. Solid 2 is neither React nor
   Solid 1:
   - props are read, never destructured
   - `createEffect(compute, apply)`
   - stores are written through a draft
   - `onSettled`, not `onMount`
   - `<Loading>`, not `<Suspense>`
   - `class={{…}}`, not `classList`
5. ui-sdk: `.agents/skills/ui-sdk/SKILL.md`, then its references
   `build-interface.md`, `agent-ready.md` and `testing.md`. Then read
   `apps/web2/node_modules/@ui-sdk/solid/docs/llms.txt` and only the
   component pages you use (§6).
6. Pierre: the `trees`, `diffs` and `highlights` skills
   (`~/.alex/skills/{trees,diffs,highlights}/SKILL.md`). There are no Solid
   bindings, so read their **vanilla** references:
   - trees: `recipe-vanilla`, `recipe-theme`, `recipe-interactions`,
     `api-core`
   - diffs: `recipe-vanilla`, `recipe-workers`, `api-types`
   - highlights: `themes`

   Check signatures in `node_modules/@pierre/*/dist/*.d.ts`. The skills may
   describe newer releases than the versions pinned in the repo.

7. `DESIGN.md`, all of it.
8. The prototype. Open it in a browser and keep its `<script>` (lines
   578–1812) beside you. Its CSS is not the spec.
9. The contracts web2 calls (§5.2), in `apps/backend/plugins/*/contract.ts`.
   `apps/web/src` shows how each contract is used today (§5.4).

## 1. Decisions

| Topic                        | Decision                                                                                                                                                                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Avatar in the sidebar footer | Removed.                                                                                                                                                                                                                   |
| Sparkles glyph               | Kept, entering with the title. Owner may still drop it.                                                                                                                                                                    |
| Settings                     | The prototype's look (a dialog with section nav on the left, rows, segmented controls, switches), carrying **every setting apps/web has today** (§6.7). `max-w-3xl h-125`, clamped to the viewport; full screen on phones. |
| Changes tab count            | Amber (`badge-attention`): it counts modified files.                                                                                                                                                                       |
| File tree rows               | Pierre's `compact` density preset (24px rows).                                                                                                                                                                             |
| Icons                        | `@lucide/solid` with `absoluteStrokeWidth`.                                                                                                                                                                                |
| Naming                       | The app's frame is the **Layout** (`components/layout/`, `AppLayout`).                                                                                                                                                     |
| Components                   | UI-only components live in `components/ui/`, like shadcn/ui. Related app components are grouped in `components/<group>/` (§4.2, §6).                                                                                       |
| Workspace                    | `apps/web2` joins the npm workspaces as `@alex/web2`. It must **not change the backend's or apps/web's lifecycle** (§3).                                                                                                   |
| Backend                      | web2 uses the existing contracts only. **No backend changes** in this plan.                                                                                                                                                |
| Pierre                       | `@pierre/trees`, `@pierre/diffs` and `@pierre/highlights` with **Pierre's own `pierre-dark` themes**. Reef styles what Pierre exposes: surfaces, fonts, radii, selection and focus (§6.5).                                 |
| apps/web code                | **A reference, not a source.** Don't copy files or import from `apps/web`. Rebuild each behavior as Solid-native code, and improve the design where it can be (§5.4).                                                      |
| Serving                      | Alex doesn't serve web2. Run web2's own server (Vite dev or preview) with a loopback proxy to a running backend (§11).                                                                                                     |
| Removed from scope           | "Alex" as a commit author, "Create branch", writing a commit message from the changes, and the reason line on Needs you rows. The Needs you section stays.                                                                 |
| Later                        | Line counts (`+42 −18`), ahead/behind with push and pull, and voice mode. Nothing for them is built, stubbed or reserved in the layout.                                                                                    |

Other rules:

- **Routes.** These match the pages the backend serves:
  - `/` and `/new` show the new-conversation screen.
  - `/c/[id]` is a placeholder inside the Layout. It shows the title,
    project and status from `ConversationRow`, plus "The conversation view
    isn't in web2 yet." It never holds `Chat`.
  - Delete the template demo (`Counter*`, `routes/users*`, `data/users.json`,
    `logo.svg`) and restyle `[...404].tsx`.
- **Sending stays on `/`.** The conversation's row appears in Working, and a
  toast confirms the start.
- **Nothing is persisted in the browser.** No `localStorage` or IndexedDB,
  because persisted browser state is stored data under `AGENTS.md`. One
  exception: a `sessionStorage` flag that keeps the contract-mismatch reload
  from looping. Panel width, open sections and expanded folders live in
  page memory.
- **No `innerHTML`.** Pierre renders into its own shadow roots.
- **Use ui-sdk for every widget it ships**, and Pierre for the tree. Write no
  hand-made `role="listbox"`, `"menu"`, `"dialog"`, `"tablist"`, `"tree"` or
  `"switch"`.
- **Drop what DESIGN.md forbids or the prototype hides:**
  - sidebar search
  - Load more (Settled pages in on scroll)
  - `.eyebrow`, `.c-hint` and `.hint`
  - the `.ap` add-project popover
  - `.frow.confirm`, `.fcheck` and `.review-btn`
  - halos on status dots
  - staggered rows in collapsible sections

## 2. Prototype → DESIGN.md translation

Never copy the prototype's hex values, pixel sizes or durations. Use this
table instead.

| Prototype                                      | web2 (DESIGN.md)                                                                                                                                      |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| body 13.5px                                    | `text-sm`                                                                                                                                             |
| `--ctl-h` 30px; `.ib.sm` 28px; `.ib.xs` 26px   | `h-8`/`size-8`; `size-7`; `size-6`                                                                                                                    |
| `.chip` 30px                                   | small ghost button `h-7`                                                                                                                              |
| top bar 52px, brand row 56px                   | both `h-12`                                                                                                                                           |
| sidebar 260px                                  | `w-64`; `w-72` as a phone sheet                                                                                                                       |
| panel 356px, 300–960px                         | `22rem`, `18rem`–`56rem`                                                                                                                              |
| hero 680px                                     | `max-w-2xl`                                                                                                                                           |
| h1 34px / 27px                                 | `text-4xl` / `text-3xl` below `md`, `font-semibold tracking-tight`                                                                                    |
| composer radius 8px, padding 16px              | `rounded-4xl`; text area `p-4`; footer `p-1.25 border-t border-border`                                                                                |
| composer buttons 7px radius                    | `rounded-xl` (concentric)                                                                                                                             |
| textarea 14.5px, 96–260px                      | `text-base md:text-sm`, `min-h-24`, `max-h-64`                                                                                                        |
| `--accent` #5b8cff as a fill                   | `bg-primary`; `ring` only for focus and indicators                                                                                                    |
| send disabled grey                             | `disabled:opacity-50`, no hover, no press scale                                                                                                       |
| `--comp-line`, `--field-line`, `--line-strong` | field edge `border-input`; decorative line `border-border`                                                                                            |
| `--hover`; `--sel-bg`                          | `bg-accent` / `bg-sidebar-accent`; `bg-selection`                                                                                                     |
| `--pop-shadow`, `--pop-line`                   | `border border-transparent ring-1 ring-floating-ring`, no drop shadow                                                                                 |
| `--fg-4` on text                               | never on text: `muted-foreground`; `faint` only for dots and meter bars                                                                               |
| radii 5 / 6 / 7 / 10 / 12px                    | `rounded-xl` / `xl` / `2xl` / `3xl` / `4xl`                                                                                                           |
| model popover 330px; other popovers ~300px     | `w-80`; `w-72`                                                                                                                                        |
| `.cmdk` 540px                                  | `max-w-lg`                                                                                                                                            |
| tab underline                                  | 2px `ring` (`tab-indicator`)                                                                                                                          |
| `.tcount` on Changes                           | `badge-attention`                                                                                                                                     |
| `.tb-badge`                                    | `bg-primary text-primary-foreground`                                                                                                                  |
| brand mark                                     | `bg-sidebar-primary size-8 rounded-2xl`                                                                                                               |
| tree rows 26px                                 | Pierre `density: "compact"` (24px)                                                                                                                    |
| diff and file view CSS, syntax colors          | Pierre `pierre-dark`, with Reef surfaces (§6.5)                                                                                                       |
| `.seg`, `.sw`, `.srow`, `.m-nav` (Settings)    | `SegmentedControl` on `bg-secondary`; `Switch` `bg-input`/`bg-primary`; rows `border-t py-3`; nav `w-50 bg-sidebar border-r`, selected `bg-selection` |
| press `scale(.96)` 120ms                       | `scale-97`, 160ms `--ease-out`                                                                                                                        |
| hover 150ms `ease-out`                         | 150ms `ease`, `background-color` and `color` only                                                                                                     |
| `popIn` 170ms                                  | `opacity` + `scale` from 0.95, 200ms `--ease-out`, origin at the trigger                                                                              |
| modal 240ms, translateY                        | `opacity` + `scale` from 0.96, 250ms; overlay fades                                                                                                   |
| sheets 280–300ms                               | `translate` 100%, 500ms `--ease-drawer`                                                                                                               |
| toast keyframes                                | `opacity` + `-translate-y-full`, 400ms `ease`, leaves upward                                                                                          |
| `rowIn` stagger                                | none; collapsibles animate `height` + `opacity` 200ms                                                                                                 |
| pulse 1.6s; spin 700ms                         | pulse 2s `ease-in-out`; spin 1s `linear`                                                                                                              |
| hero `rise` 340ms / 45ms                       | 300ms `--ease-out`, 8px, 50ms stagger, first app load only                                                                                            |
| project line 10.5px mono; counts 18px; `kbd`   | `font-mono text-xs`; `badge` `h-5`; `kbd` `h-5 rounded-lg px-1 text-xs font-medium`                                                                   |
| focus outline                                  | `focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30`                                                                           |
| breakpoint 760px                               | `md` (48rem)                                                                                                                                          |

## 3. Workspace without touching the existing lifecycle

Alex's update flow and `apply_changes` run the root `npm run typecheck`, and
the update flow builds `@alex/web` (`apps/backend/src/hosts/updates.ts`).
Joining the workspace must leave both exactly as they are: a web2 problem
must never block an update.

1. **Workspaces:** add `"apps/web2"` to the root `workspaces`. Delete
   `apps/web2/pnpm-lock.yaml`, `apps/web2/pnpm-workspace.yaml` and
   `apps/web2/node_modules`. Run `npm install` at the root.
2. **Root scripts:** today `build`, `typecheck` and `test` use
   `--workspaces`, which would pull web2 in. Name the existing workspaces
   instead, so they behave as before:

   ```json
   "build": "npm run build -w @alex/web --if-present",
   "typecheck": "npm run typecheck -w @alex/app -w @alex/backend -w @alex/web",
   "test": "npm run test -w @alex/backend -w @alex/web",
   "web2": "npm run -w @alex/web2",
   "web2:check": "npm run typecheck -w @alex/web2 && npm run test -w @alex/web2 && npm run build -w @alex/web2"
   ```

   Read the current root `package.json` first. Keep every workspace that
   `--workspaces` reaches today, with or without `--if-present`. Before
   committing, confirm that `npm run typecheck`, `npm test` and
   `npm run build` run the same commands they ran before.

3. **Lockfile:** the `package-lock.json` diff may only **add** packages. Check
   with `npm ls --all -w @alex/web -w @alex/backend` before and after: no
   version of anything apps/web or the backend uses may change.
   - Give web2's shared tools (Vite, Vitest, Tailwind, TypeScript, Pierre,
     Fontsource) the ranges apps/web uses, so they resolve to one copy.
   - If npm reports a peer conflict, stop and report it. Don't use `--force`
     or `--legacy-peer-deps`.
   - `package-lock.json` is a web build input, so the next update rebuilds
     apps/web once with the same output. Say so in the commit message.
4. **Lint and format:** root `npm run lint` and `format` already cover
   `apps/web2/src`, with the Solid v2 rules. Keep that.
5. **`apps/web2/package.json`:**
   - name `@alex/web2`, `"private": true`
   - scripts:
     - `"dev": "vite"`
     - `"build": "tsc --noEmit && vite build"`
     - `"preview": "vite preview"`
     - `"typecheck": "tsc --noEmit"`
     - `"test": "vitest run"`
   - dependencies:
     - `@alex/app` `*`
     - `@earendil-works/chord` and `@earendil-works/pi-schema` `1.6.1`
     - `@pierre/diffs` `1.6.4`, `@pierre/trees` `1.0.0`,
       `@pierre/highlights` `0.4.0` and `@pierre/theme` `2.0.0`, the versions
       the repo already resolves
     - `@lucide/solid`
     - `@fontsource-variable/geist` and `@fontsource-variable/geist-mono`
     - `qrcode`, for Settings › Devices. Use the same version as apps/web.
     - keep the Solid, router, ui-sdk, Tailwind and Vitest dependencies
   - devDependencies: `@types/node` and `@types/qrcode` at apps/web's
     versions.
6. **`tsconfig.json`:**
   - extend `../../tsconfig.base.json`
   - keep `jsx: preserve` and `jsxImportSource: @solidjs/web`
   - add `allowImportingTsExtensions`, `resolveJsonModule` and
     `types: ["vite/client", "node"]`
   - add `paths`: `@/*` → `./src/*`, `@plugins/*` → `../backend/plugins/*`
   - `include` `src`, `vite.config.ts`, `vitest-setup.ts` and
     `file-routes.d.ts`
7. **`vite.config.ts`:**
   - aliases for `@` and `@plugins`
   - `optimizeDeps: { exclude: ["@ui-sdk/core"] }`
   - `worker: { format: "es" }`
   - the backend proxy (§11)
   - keep the jsdom `test` block
8. **Tests stay on jsdom**, which ui-sdk's stubs target. `vitest-setup.ts`
   needs:
   - jest-dom
   - `globalThis.__UI_SDK_STRICT__ = true`
   - the jsdom stubs from `references/testing.md#jsdom`
   - a `matchMedia` stub
   - `afterEach(cleanup)`

   `isolate: false` is set, so no state may live at module scope.

9. **Docs** in the first commit:
   - `docs/configuration.md`: web2 is a workspace, not part of
     `build`/`typecheck`/`test`. Run it with `npm run web2 -- dev` and check
     it with `npm run web2:check`.
   - `AGENTS.md`:
     - "Before every commit": also run `npm run web2:check` when
       `apps/web2` changes.
     - The Tests line: "happy-dom in `apps/web`, jsdom in `apps/web2`".
   - `apps/web2/README.md`: rewritten for web2.
   - Commit `file-routes.d.ts` whenever it's regenerated.

## 4. Theme and primitives

### 4.1 `src/App.css`

```css
@layer ui-sdk;
@import "tailwindcss";

@theme {
  --font-sans: "Geist Variable", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "Geist Mono Variable", ui-monospace, monospace;
  --color-background: #0a0f1d;
  /* …every color in DESIGN.md's front matter, as --color-<name> … */
  --radius: 0.25rem;
  --radius-sm: calc(var(--radius) * 0.6);
  --radius-md: calc(var(--radius) * 0.8);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) * 1.4);
  --radius-2xl: calc(var(--radius) * 1.8);
  --radius-3xl: calc(var(--radius) * 2.2);
  --radius-4xl: calc(var(--radius) * 2.6);
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
  --animate-pulse: pulse 2s ease-in-out infinite;
  --animate-spin: spin 1s linear infinite;
}
```

- **Fonts:** Fontsource, imported in `App.tsx`. Nothing loads from other
  origins.
- **`@layer base`:** `color-scheme: dark`, `bg-background text-foreground
  font-sans text-sm antialiased`. Controls that draw their own pressed state
  set `-webkit-tap-highlight-color: transparent`.
- **Reduced motion:** surfaces cross-fade their `opacity` over 200ms `ease`,
  and the pulse holds still. Use `motion-safe:` on movement.
- **Values:** standard steps only, except DESIGN.md's `p-1.25`.

### 4.2 `src/components/ui/`

This folder holds web2's own design-system layer, organized like shadcn/ui:
one file per component, named for it (`button.tsx`, `dialog.tsx`,
`menu.tsx`). Each file is a styled wrapper over the ui-sdk parts, so app code
composes `<Dialog>`, `<DialogContent>` and `<MenuItem>` and never repeats
Reef classes.

Rules for `components/ui/`:

- **UI only.** It never imports from `data/`, `state/`, `lib/chord/` or
  another `components/<group>/`, and never takes a contract type. Props are
  plain values, children and callbacks.
- **One component, or one family of parts, per file**, exported by name:
  `dialog.tsx` exports `Dialog`, `DialogTrigger`, `DialogContent`,
  `DialogTitle`, `DialogDescription` and `DialogClose`.
- **Wrap ui-sdk and keep its API.** Re-export the parts with Reef classes
  merged into `class`, forward every prop and ref, and keep ui-sdk's names
  and composition. Don't invent a parallel API. A part that needs no style
  is re-exported as is.
- **Reef owns the styles here.** Each component holds its variants and
  states (`data-open`, `data-highlighted`, `data-disabled` and so on), the
  popup motion, and the keyboard rule in §4.3. App code adds only layout
  classes.
- **No app copy.** Labels come in as props. The only defaults are generic
  accessible names, such as "Close".
- These files are hand-written, not vendored, so they're formatted and
  linted like the rest of `src`. The root rule about vendored shadcn files
  covers only `apps/web/src/components/ui/`.

The files:

| File                                                                                                              | Wraps                                         |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `button.tsx`, `icon-button.tsx`                                                                                   | `@ui-sdk/solid/button`, `tooltip`             |
| `tooltip.tsx`                                                                                                     | `tooltip`                                     |
| `input.tsx`, `textarea.tsx`, `field.tsx`                                                                          | `input`, `textarea`, `field`                  |
| `menu.tsx`                                                                                                        | `menu`, including radio groups and indicators |
| `popover.tsx`                                                                                                     | `popover`, with the phone `presentation`      |
| `command.tsx`                                                                                                     | `command`                                     |
| `dialog.tsx`, `alert-dialog.tsx`, `drawer.tsx`                                                                    | `dialog`, `alert-dialog`, `drawer`            |
| `tabs.tsx`, `collapsible.tsx`, `resizable.tsx`                                                                    | `tabs`, `collapsible`, `resizable`            |
| `segmented-control.tsx`, `switch.tsx`                                                                             | `segmented-control`, `switch`                 |
| `toast.tsx`                                                                                                       | `toast` (the region and one toast)            |
| `kbd.tsx`, `badge.tsx`, `status-dot.tsx`, `section-label.tsx`, `brand-mark.tsx`, `empty-state.tsx`, `spinner.tsx` | plain elements                                |
| `view-stack.tsx`                                                                                                  | the stacked-views primitive (below)           |
| `styles.ts`                                                                                                       | the shared class strings (below)              |

What the components hold:

- **Icons:** `@lucide/solid` with `absoluteStrokeWidth`, `aria-hidden`.
  - Stroke 1.5 beside regular text, 2 beside `font-medium` labels and on
    standalone icon buttons.
  - Size 16, or 12 inside `xs` buttons.
  - The brand mark is the prototype's `logo` path, in `brand-mark.tsx`.
- **`button.tsx`:**
  - Variants: `primary`, `secondary`, `ghost` and `icon`.
  - Sizes: `xs` (h-6), `sm` (h-7), default (h-8) and `lg` (h-9), all
    `rounded-2xl`.
  - `border border-transparent`, so the focus recipe draws a solid edge.
  - Press: `motion-safe:active:not-disabled:scale-97` with
    `transition-[scale,background-color,color]`.
  - Disabled: `opacity-50`.
  - `pointer-coarse:min-h-11`.
  - `iconSide` trims 2px of padding on the icon's side.
- **`icon-button.tsx`:** an icon `Button` in a `Tooltip` (`type="label"`)
  that carries its name. Every icon-only control uses it.
- **Small parts:**
  - `kbd`
  - `badge` (`neutral` | `attention`)
  - `status-dot` (`size-1.5 rounded-full`): `attention` is `bg-attention`,
    `working` is `bg-link motion-safe:animate-pulse`, `settled` is
    `border border-faint`
  - `section-label` (`overline`)
- **`styles.ts`:** class strings `floating`, `field`, `menuItem` and
  `popupMotion`, used only inside `components/ui/`. `popupMotion` is the ui-sdk `data-starting-style` /
  `data-ending-style` transition, with `data-instant:transition-none`.
- **`view-stack.tsx`:** one primitive for stacked views with Back. The side
  panel (§6.5) and Settings detail pages (§6.7) both use it. It holds:
  - a typed stack of views
  - `open(view)`, which saves the list's scroll position and the opener
    element
  - `back()`, which restores both
  - Esc goes back while focus is inside
  - focus moves to Back on open
  - nothing animates

### 4.3 No animation when opened from the keyboard

The popup wrappers in `components/ui/` (`dialog`, `alert-dialog`,
`popover`, `menu`, `drawer`) handle this themselves, so app code never
repeats it. Each one keeps `details.source` from `onOpenChange` and passes
`onOpenChange` on to the caller. When the source is `"keyboard"`, the
content gets `data-instant`. This covers:

- Settings (⌘,)
- Add project (⌘⇧N)
- pickers opened with Enter or Space
- Esc closes

Tab switches, stacked views, the desktop sidebar toggle, hover actions and
resizing never animate.

## 5. Data

### 5.1 Chord in Solid: `src/lib/chord/`

Write these modules fresh. `apps/web/src/lib/chord.ts`, `lib/reconnect.ts`
and `@earendil-works/chord/dist/react/{hooks,stores}.js` are references for
behavior only.

- **`connection.ts`:** one owner of the `/chord` WebSocket.
  - `createHost` from `@alex/app/v1`.
  - `webSocketLink` to `/chord` on the page's own origin, which is web2's
    proxy (§11).
  - Reconnect with backoff (250ms up to 5s). Retry at once on `online`,
    `visibilitychange` and `focus`.
  - A 401 from `/owner/session` redirects to `/signin`.
  - A contract mismatch reloads the page once, guarded by the
    `sessionStorage` flag.

  It exposes `connection()`, a Solid accessor of a union: `connecting` |
  `connected` | `reconnecting { retryAt }` | `signed-out`. Keep it a
  state machine with one pure `step(state, event)` function, testable without
  a socket. That's simpler than apps/web's callback mix.

- **`primitives.ts`:**
  - `contract(Type, () => params | undefined)` returns
    `{ ref(), state(), error() }`. It holds while params are defined, and
    releases when they change (compared with `canonicalJson`) or on cleanup.
    `undefined` params mean no hold, so one primitive replaces both
    `useContract` and `useOptionalHold`.
  - `live(() => watchable)`: an accessor over `watchable.watch(ctx)`, aborted
    on cleanup, `undefined` until it has a value.
  - `call(Type, params, fn)`: a one-off `host.get(...)`, released after the
    call (apps/web's `withContract`).

  Hooks take accessors and read them in their own memos. Never `untrack`.

### 5.2 The data seam: `src/data/`

Components get data only from one context, **`AppData`**. It has two
implementations:

- `createChordData(host)`
- `createFixtureData(fixtures)`: for tests and `vite --mode fixtures`, which
  runs with no backend. Fixtures are the prototype's data, retyped as
  contract types.

Domain modules return accessors and async methods. Types are the contracts'
own (`Static<typeof …>`, `CatalogRow`, `Project`, `WorkingChange`,
`ModelInfo`, `ProjectBranches`, `DirectoryListing`, `Repo`, `Side`,
`CommitSummary`, `CommitDetail`, `Worktree`, `ProviderStatus`, `LoginState`,
`Device`, `SettingsValues`). Never redeclare them.

| Module             | Contract and members                                                                                                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projects.ts`      | `Projects`: `projects`, `add`, `rename`, `remove`, `touch`, `branches`, `directories`                                                                                                                       |
| `conversations.ts` | `ConversationListView { view, scope: "[]" }`: `list`, `loadOlder`. `ConversationStatus`: `statuses`. `ConversationRow { id }`                                                                               |
| `start.ts`         | `Conversations.create`                                                                                                                                                                                      |
| `models.ts`        | `Providers`: `models`, `statuses`, `setApiKey`, `logout`, `startLogin`, `setEnabledModels`, `refreshModels`. `Login { id }`: `value`, `answer`, `cancel`                                                    |
| `settings.ts`      | `Settings`: `values`, `set`                                                                                                                                                                                 |
| `checkout.ts`      | `ProjectFiles { project, watch }`: `repo`, `revision`, `changes`, `staged`, `truncated`, `files`, `read`, `diff`, `log`, `commit`, `stage`, `unstage`, `discard`, `createCommit`, `switchBranch`, `refresh` |
| `worktrees.ts`     | `Worktrees`: `worktrees`, `status`, `remove`                                                                                                                                                                |
| `devices.ts`       | `Devices`: `devices`, `current`, `localOnly`, `addLink`, `rename`, `signOut`, `signOutAll`                                                                                                                  |

Rules:

- Never hold `Chat`, `Transcript` or `Voice`.
- Hold `ProjectFiles` with `watch: true` only while the side panel shows that
  project; otherwise `watch: false`, which the composer uses to read
  `repo.branch`. Call `refresh()` when the composer gains focus.
- Show `error.message` from a refusal, and branch on `PluginError.code`.
  Never invent server errors.

### 5.3 Screen state: `src/state/`

`createAppState(data, toaster)` is provided through `<AppStateContext>`. No
module-scope state.

The store holds:

- `projectId`
- `nextId`, a UUIDv7
- `draft`
- `checkout`, `worktreeBase`
- `chosenModel`, `chosenThinking`
- `ui`:
  - `sidebarOpen`, `panelOpen`, `tab`, `sections`
  - `expanded` (folders per project)
  - `firstLoad`

The panel's view stack lives in its `ViewStack`.

Derived memos:

- **Sidebar groups.**
  - Working: `statuses[id].working`.
  - Settled: `settled`.
  - **Needs you:** everything else.

  Each row also gets `unread` (`lastAnswer > readThrough`) and its project's
  name. Rows without a project read "No project"; rows whose project is gone
  read "Project removed".

- **Model choice** (`state/model-choice.ts`): the `ModelChoice` interface
  the composer takes (§6.3), one pure function `resolveModelChoice({ models,
  settings, chosen })` → `{ model, missing, thinking }`, and
  `createDraftModelChoice(data)` for a new conversation, built on one memo:
  - The model is the one chosen here, or else `defaultModel`.
  - The level is the one chosen here, or else `thinkingByModel`, or else
    `defaultThinking`, or else `medium`, clamped to the model's levels.
  - Picking a model writes `thinkingByModel` with `Settings.set` only when
    the level changed.
- **Send's disabled reason**, with the strings apps/web uses today:
  - "Loading models…"
  - "Connect a provider to start."
  - "<Provider> <model> isn't available. Choose another model."
  - "Project folder not found. Choose another project."
  - "Loading the checkout's git branch…"
  - "Choose a base branch for the worktree."
- **Git branch control** (`state/git-branch-control.ts`): a union the
  composer's `BranchPicker` renders.
  - `switch` when the project's checkout is used: picking checks out.
  - `base` in worktree mode: picking only sets the base.
  - `fixed { reason }` otherwise: shown read-only.
- **Worktree draft:**
  - The base follows `repo.branch ?? repo.head` until the owner picks one.
  - The branch name is `alex/<last 8 hex of nextId>`.
  - Only git projects can pick worktree mode.

### 5.4 Reference apps/web, then design better

Rebuild each behavior below, Solid-native and smaller. Write tests for the
new modules, not ports of apps/web's tests.

| Behavior                         | apps/web today                                                 | web2 design                                                                                                                                                                                                                                                     |
| -------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Holding contracts                | `useContract`, `useOptionalHold`, React `useHold`              | one `contract()` primitive (§5.1)                                                                                                                                                                                                                               |
| Connection                       | module-level variable + listeners + callbacks                  | a pure `step()` state machine behind one accessor                                                                                                                                                                                                               |
| Starting a conversation          | `ConversationStarts` class, listeners, `useConversationStarts` | a Solid `action` (Solid 2 docs). It calls `create` and, on a lost answer, `yield until(() => connected())`, then calls again with the same `id`/`requestId`. A refusal resolves to `{ refused, message }` for the composer. No queue: each start is one action. |
| Files queries                    | `FilesCache` class with listeners and a byte budget            | async memos keyed by `[project, revision, query]` under `<Loading>`. `latest()` keeps the old answer visible while a new revision loads. A small per-project LRU map keeps revisits instant.                                                                    |
| Optimistic edits                 | `useOptimisticCall`                                            | `createOptimisticStore` / `action` for settings, staging, project rename and device rename                                                                                                                                                                      |
| Model choice                     | a hook with refs and setters                                   | the pure `resolveModelChoice` plus one memo                                                                                                                                                                                                                     |
| Stacked panel and settings pages | `lib/panel.ts`, `useSettingsNav`, two systems                  | one `ViewStack` (§4.2)                                                                                                                                                                                                                                          |
| Folder browser path parsing      | `browser.ts`                                                   | the same pure helpers (`splitPath`, `visibleEntries`), written fresh with tests                                                                                                                                                                                 |
| Error text                       | `errorMessage` per call site                                   | one `errorText(error)` in `lib/errors.ts`                                                                                                                                                                                                                       |

## 6. Features

```
src/
  App.tsx  Document.tsx  router.ts  App.css
  routes/{index,new}.tsx  routes/c/[id].tsx  routes/[...404].tsx
  lib/chord/{connection,primitives}.ts  lib/{ids,media,time,errors}.ts
  data/{app-data,projects,conversations,start,models,settings,checkout,worktrees,devices}.ts  data/fixtures/
  state/{app-state,model-choice,git-branch-control}.ts(x)
  components/
    ui/                 UI only, shadcn-style (§4.2)
    layout/             app-layout, top-bar, connection-banner
    sidebar/            conversation-sidebar, conversation-row
    composer/           composer, model-picker, branch-picker
    new-conversation/   new-conversation, hero, project-picker, checkout-picker
    side-panel/         side-panel, files-tab, changes-tab, branch-bar, commit-box,
                        change-section, change-row, commit-timeline,
                        diff-view, file-view, commit-view
    pierre/             theme, workers, file-tree, code-diff, code-file
    add-project/        add-project-dialog
    settings/           settings-dialog, general, providers, provider-detail, sign-in,
                        projects, worktrees, devices, add-device
```

- **A group** is a folder of components that change together for one part of
  the screen. Files inside a group import `components/ui/`, `data/`, `state/`
  and their own siblings. A component used by two groups moves to the group
  that owns it, or to `components/ui/` if it's UI only. The model picker is
  in `composer/`, and Settings › General imports it from there.
- **`components/composer/`** is shared. The new-conversation screen uses it
  now, and the conversation view will use it next, so it knows nothing about
  drafts versus conversations (§6.3).
- **`components/pierre/`** holds the Pierre wrappers and the theme. It is
  domain-free like `ui/`: `FileTree` takes paths, git statuses and
  callbacks, and `CodeDiff` takes a parsed diff. It stays a group of its
  own because it wraps Pierre, not ui-sdk.
- **No folder nesting** inside a group, and no `index.ts` barrels. Import
  each file directly.
- Routes only compose components; they hold no markup of their own beyond
  the page frame.

### 6.1 Layout (`components/layout/`)

- **`AppLayout`** is the router root: the sidebar, the main column (top bar
  plus the route) and the side panel.
- **`isPhone()`** is an accessor over `(max-width: 47.999rem)`, subscribed in
  `onSettled`. Crossing the breakpoint closes popovers. On desktop the
  sidebar and panel open; on phones they close.
- **Desktop:** flush columns.
  - Sidebar: `w-64 bg-sidebar border-r border-sidebar-border`.
  - Main: `bg-background`.
  - Side panel: `bg-sidebar border-l`, in a `Resizable` with a handle named
    "Resize files and changes". `defaultSize="22rem" minSize="18rem"
    maxSize="56rem"`; a double-click resets it.

  Toggles are instant.

- **Phone:**
  - The sidebar is a `Drawer side="start"` (`w-72`).
  - The panel is a `Drawer side="bottom"` (`h-7/8`) with a handle
    (`w-9 h-1 rounded-full bg-input`).
  - Both use the `overlay` backdrop, 500ms `--ease-drawer`, and safe-area
    padding. Opening one closes the other.
- **Top bar** (`h-12 border-b`):
  - Toggle sidebar (`PanelLeft`, or `Menu` on phones), `aria-pressed`.
  - A crumb (`text-sm text-subtle-foreground`, hidden on phones): "New
    conversation", or the title on `/c/:id`.
  - A spacer.
  - The "Files and changes" toggle (`PanelRight`, or `GitCompare` on
    phones). On phones it carries a change-count badge.
- **Global keys:**
  - ⌘/Ctrl+, opens Settings.
  - ⌘/Ctrl+⇧N opens Add project.
  - Esc: ui-sdk closes popups first. `ViewStack` handles Back. Otherwise Esc
    closes the phone drawers, and focus returns to their toggle.
- **ConnectionBanner:**
  - While reconnecting: "Reconnecting…", a `floating` notice at the top.
  - `signed-out` redirects to `/signin`.

### 6.2 Sidebar (`components/sidebar/`)

- **Brand row** (`h-12 px-3`): the mark, `alex` (`font-semibold
  text-base`), a spacer, then icon buttons:
  - Add project.
  - New conversation: clears the draft, picks a new `nextId`, resets the
    worktree and model choice, and focuses the composer.
  - Close menu, on phones only.
- **List** (`overflow-auto overscroll-contain`):
  - **Needs you:** always open. An `overline` label and an `attention`
    count. Empty: "Nothing is waiting on you."
  - **Working:** a Collapsible, open by default. Empty: "Nothing running
    right now."
  - **Settled:** a Collapsible, closed by default. An
    `IntersectionObserver` sentinel at the end calls `loadOlder()` while
    `moreAfter`. If loading fails: "Couldn't load older conversations." with
    Retry.
  - Counts cover the loaded rows, 50 per page.
- **Row:** a button, `rounded-xl px-3 py-2`, hover `bg-sidebar-accent`,
  selected `bg-selection`. Inside:
  - a dot, with a hidden state for screen readers ("Needs you: ",
    "Running: ", "Settled: ")
  - the project in `font-mono text-xs text-muted-foreground`
  - the title in `text-sm truncate`. Settled titles use
    `text-subtle-foreground`; unread ones `font-medium text-foreground`.
  - the age at the top right, in mono, from `updatedAt`, formatted "now",
    "4m", "3h", "2d" or "1w". One shared signal ticks each minute.

  Needs you rows get the amber rule
  `relative before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-attention`.
  They have no reason line. Pressing a row goes to `/c/:id` and closes the
  phone drawer.

- **Footer** (`border-t px-3 py-2.5`): the Settings ghost button only.

### 6.3 Composer and new conversation

#### Composer (`components/composer/`)

The composer is the message box, its footer, and the branch control under
it. The new-conversation screen and the future conversation view both use it,
so it takes everything that differs between them as props, and never reads
`AppState` or calls `Conversations.create`.

```ts
type ComposerProps = {
  draft: string;
  onDraftChange: (text: string) => void;
  placeholder: string;
  /** Resolves once the message is accepted; a refusal resolves with its message. */
  send: (
    text: string,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  disabledReason: string; // "" when Send is allowed
  error?: string; // shown under the box
  models: ModelChoice;
  /** Left of the row under the box, such as the checkout picker. */
  footerStart?: JSX.Element;
  branch?: GitBranchControl; // the right of that row; absent shows nothing
  ref?: (api: { focus(): void }) => void;
};
```

- **`ModelChoice`** is an interface in `state/model-choice.ts`:
  `models()`, `model()`, `thinking()` and `choose(model, level?)`.
  - `createDraftModelChoice(data)` implements it for a new conversation,
    from settings (§5.3).
  - The conversation view will implement it over `Chat.configure` later.
  - `ModelPicker` takes a `ModelChoice` and nothing else, so Settings ›
    General can reuse it with a `ModelChoice` over `defaultModel` and
    `defaultThinking`.
- **`GitBranchControl`** (the `switch` / `base` / `fixed` union, §5.3) is
  defined in `state/` too. `BranchPicker` renders all three. `fixed`
  covers a conversation in a worktree, which shows its branch read-only.
- The composer may read `AppData` only through `BranchPicker`, which loads
  `Projects.branches` and calls `switchBranch`. Groups may import `data/`.

#### New conversation (`components/new-conversation/`)

`new-conversation.tsx` composes the hero and the composer for `/`.

- It owns the draft, `nextId`, the worktree draft and the send action
  (`Conversations.create`), and passes them to `Composer`.
- `CheckoutPicker` goes in as `footerStart`.
- The branch control goes in as `branch`.

The composer's look and behavior below are the same wherever it's used; only
the copy passed in differs.

- **Layout:** `flex-1 overflow-auto`, centered, `px-6 pt-8 pb-24`, with a
  `max-w-2xl` column and centered text. On phones the composer sits at the
  bottom and the head centers above it.
- **Head:**
  - **Glyph:** `size-11 rounded-3xl bg-ring/10 text-link ring-1 ring-inset
    ring-ring/30`, with `Sparkles` at 20.
  - **Question:** "What should we build in <project>?". The project name is a
    Menu trigger:
    - `underline decoration-ring/60 decoration-2 underline-offset-4`
    - hover: `text-link decoration-current`
    - a chevron that rotates 180° while open
    - labeled "Project: alex. Change project"
  - Below it (`mt-3 text-sm text-muted-foreground`): "Or <start without a
    project>".
  - **Without a project:** "What should we build?" and "Alex will work in a
    scratch folder. <Choose a project>".
  - Changing the project cross-fades the title.
  - **Project selection:** the project is `?project=<id|none>`. Without the
    parameter, use the most recently used project (`lastUsedAt`).
- **First load:** the title, composer and selectors rise 8px from
  `opacity-0` over 300ms `--ease-out`, with delays 0, 50 and 100ms. Use
  `starting:` transitions while `ui.firstLoad` is true, and clear it in
  `onSettled`.
- **Composer:** `mt-6 bg-card border border-input rounded-4xl`, with
  `focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30`.
  - A hidden label "Message".
  - A `Textarea`: `rows=3`, `p-4 pb-1.5`, `text-base md:text-sm leading-6`,
    autosizing up to `max-h-64`.
  - Placeholder, passed in by `new-conversation.tsx`: "Describe a task for
    <name>, paste an error, or ask a question". Without a project: "Ask
    anything, or describe something to build from scratch".
  - **Keys:** Enter sends. Shift+Enter inserts a newline, and so does Enter
    during IME composition and on a coarse pointer.
  - **Footer** (`flex items-center gap-1 p-1.25 border-t`): a spacer, then:
    - **Model button:** a ghost `rounded-xl h-8 ps-2.5 pe-2`, holding:
      - the name
      - the level, in `text-muted-foreground capitalize`: "No thinking" when
        off, nothing for models without thinking
      - `ChevronsUpDown` at 12

      Without a model it reads "Choose a model".

    - **Send:** `bg-primary text-primary-foreground size-8 rounded-xl`,
      `ArrowUp`. Disabled while the draft is blank or a disabled reason
      exists. The reason is its tooltip, and a `text-xs
      text-muted-foreground` line below the composer.
- **Send** (`new-conversation.tsx`'s `send` prop): call
  `Conversations.create` with:
  - `id`: `nextId`
  - `projectId`
  - `model`, `thinking`
  - `content`: the trimmed text
  - `requestId`: a new UUIDv7
  - `worktree: { base, branch }` in worktree mode

  Then:
  - Clear the draft, pick a new `nextId`, and `touch` the project.
  - Toast "Started in alex · main", "Started in alex · new worktree from
    main" or "Started in a scratch folder".
  - A lost answer retries with the same IDs (§5.4).
  - A refusal puts the text back and shows the server's message below the
    composer. Worktree refusals (`branch_exists`, `branch_invalid`,
    `branch_not_found`, `worktree_failed`, `not_git`) show beside the branch
    picker instead.
  - The composer keeps no draft of its own: `draft` is a controlled prop.
    When `send` resolves `ok`, the caller clears the draft, shows the toast
    and owns the retry. When it resolves `ok: false`, the caller leaves the
    text in place and passes the message as `error`.

- **Under the composer** (`mt-2.5 flex justify-between`): small ghost
  buttons, `h-7`, with a trailing `ChevronDown`, `ps-2.5 pe-2`.
  - **Checkout picker** (`new-conversation/`, git projects only): `Folder` or `GitFork`, reading
    "Current checkout" or "New worktree". It opens a Menu radio group, "Where
    Alex works":
    - "Edits files in <displayPath> on <branch>"
    - "An isolated copy on a new branch, alex/1a2b3c4d, from main. Your
      checkout stays untouched."
  - **Branch picker** (`composer/`): `GitBranch` and a mono label: the branch, or
    `detached a41c9e2`. In worktree mode it reads `from main`. It's labeled
    "Branch: main", or "Base branch: main".
    - It opens a Popover (`align="end"`) with a Command:
      - "Find a branch"
      - a heading: "Branches", or "Start the worktree from"
      - Local and Remote groups from `Projects.branches({ id })`, loaded on
        open with an `AbortController`
    - **`switch` mode:** `onAction` returns the `switchBranch` promise, so
      the item shows pending. A refusal keeps the popover open, with a
      `role="alert"` line. Branches checked out in another worktree
      (`elsewhere`) are disabled, titled "Checked out in another worktree".
    - **`base` mode:** picking sets the base.
    - Empty: "No branches match."
  - **No project:** a static chip, `CircleDashed` "Scratch folder", with the
    note "No branch — files stay with this conversation".
  - **Non-git folder:** the folder name, with the note "Not a git folder".
- **Project picker** (`new-conversation/`): a Menu (`align="center"`,
  `w-72`).
  - Group "Projects": each project's name, then its mono `displayPath`, with
    a check on the current one. A missing folder reads "Folder not found"
    and is disabled.
  - A separator, then "No project" (a radio) and "Add project…", which
    returns focus to the trigger afterward.
- **Model picker** (`composer/`): a Popover (`side="top" align="end"`,
  `w-80`) around a Listbox (manual activation) with no search field. Focus
  sits on the highlighted row.
  - **Items:** enabled models, plus the current one, grouped by provider.
  - **Rows:** a check column, the name, the draft level (`text-xs
    capitalize`), and a meter: one `w-1` bar per level, from `h-1.5` up.
    Bars at or below the level are `bg-muted-foreground` (`bg-foreground` on
    the highlighted row); the rest are `bg-faint`. The bars are
    `aria-hidden` spans that pick a level on press.
  - **Keys:** ↑/↓ move the highlight. ←/→ change the highlighted model's
    draft level, for models that think, without wrapping. `preventDefault`
    them. Enter or a click commits the model and its level, and focus goes
    back to the message box (`returnFocus`); Esc returns it to the trigger.
  - **Each open:** drafts reset, and the current model is highlighted.
  - **Hints** (`md` and up): `↑↓` Model · `←→` Thinking · `↵` Use both.
  - **Phone** (the popover presents as a sheet): a tap highlights a model.
    Below the list, a segmented control sets its level (or "answers without
    thinking"), and a full-width button with the model and level commits.
  - **No provider:** "Connect a provider in Settings.", with a button that
    opens Settings › Providers.

### 6.4 Side panel lists (`components/side-panel/`)

The panel shows the selected project's checkout through `ProjectFiles {
project, watch: true }`. On `/c/:id` it shows that conversation's project.

Without a project, or with its folder missing, the panel holds only an
empty state: `CircleDashed`, "No project", and "Files and changes appear here
once this conversation has a project."

- **Header** (`h-12 border-b px-3`):
  - Tabs: Files, and Changes with an amber count.
  - A spacer, then Close.
  - Tabs are `h-full text-sm font-medium text-muted-foreground`, selected
    `text-foreground`, with a 2px `ring` indicator. No animation.
- **Files:** the Pierre tree (§6.5).
- **Changes:**
  - **Branch bar:** `GitBranch` and the mono branch, or `detached <short>`.
    Nothing else: ahead/behind and push/pull come later.
  - **Commit box**, shown while there are changes:
    - The textarea "Commit message" (`field`, `min-h-14`,
      `text-base md:text-sm`).
    - Footer: a hint, a spacer, then a primary `sm` button with Kbd `⌘↵`.
      - With `staged > 0`: "3 of 5 files staged", "Commit".
      - Without: "Nothing staged · commits all 5", "Commit all".

      `staged` is the server's count; it keeps counting past the 1,000-row
      list. The button is disabled while the message is blank or a commit
      is running.

    - ⌘/Ctrl+Enter calls `createCommit({ message, all: staged === 0 })`.
      - Success: clear the message and toast "Committed <short> · <subject>".
      - Refusal: a `role="alert"` line.
    - **No changes:** `Check`, "Working tree clean", "Nothing to commit on
      main."
  - **Staged, Changes and Commits** use one `change-section.tsx`, a
    Collapsible. Its header is the `overline` title, a count and a chevron,
    with `size-6` ghost actions:
    - Staged: − "Unstage all".
    - Changes: ↺ "Discard all changes", then + "Stage all".
  - **Which section a change is in:**
    - `staged !== null` → Staged.
    - `unstaged !== null` → Changes.
    - A partly staged file shows in both. Each row opens the diff of its own
      `stage`.
  - **Change row** (`h-8 rounded-xl`, hover `bg-sidebar-accent`): one
    button opens the diff.
    - The name, in `text-sm`.
    - The folder, in `text-xs text-muted-foreground`, truncated from the
      start (`direction: rtl` + `text-left`, with `<bdi>`).
    - A status letter in mono `text-xs`: M `text-modified`, A/U
      `text-added`, D `text-removed`, C `text-destructive`.
    - Actions show on hover and `focus-within` (always on touch):
      - Staged rows: − Unstage.
      - Changes rows: ↺ Discard changes, then + Stage. Conflicted rows have
        no Discard.
    - Discard acts at once, without confirming, and toasts "Discarded
      changes to <name>" / "Discarded N changes".
    - Focus after an action: the opposite action on the same path, or else
      that path's row.
  - **Commit timeline:** `log({ skip, limit: 50 })`, loading more when the end
    of the list scrolls into view.
    - A 1px `bg-border` rail with `size-2.5 rounded-full
      bg-muted-foreground` dots.
    - Each row: the subject (`text-sm truncate`), then a meta line: the mono
      `short` hash · the author · the age.
    - A chevron at the end. The row opens the commit view.

### 6.5 Pierre: tree, diffs, files (`components/pierre/`, `components/side-panel/`)

Pierre's `pierre-dark` themes color everything inside its views: syntax,
diff lines and gutters. Reef styles only what Pierre exposes, so its
surfaces sit flush with the panel:

- backgrounds
- font families and sizes
- radius
- selection
- focus
- the git status colors

Each wrapper in `components/pierre/` is a Solid component that creates its
Pierre instance in `onSettled`, renders into a sized wrapper, and calls
`cleanUp()` on cleanup. It calls `render` or `resetPaths` again when its
props change. The wrappers take plain props. The side-panel components
load the data and pass it in.

- **`theme.ts`:**
  - Import `pierreDark` from `@pierre/theme/pierre-dark`.
  - `treeStyles = { ...themeToTreeStyles(pierreDark), ...reefTreeOverrides }`.
    Verify the shape `themeToTreeStyles` accepts in the 1.0.0 `.d.ts`.
  - Diffs use `theme: "pierre-dark"` and `themeType: "dark"`.
  - A short `unsafeCSS` string sets the Reef surfaces:
    - the code background `var(--color-code)`
    - `font-family: var(--font-mono)`
    - `font-size: var(--text-xs)`, `line-height: 1.25rem`
- **`FileTree`** (`file-tree.tsx`): props `paths`, `gitStatus`, `expanded`,
  `onExpandedChange`, `onOpen(path)` and `label`. It creates
  `new FileTree({...})` from `@pierre/trees` with:
  - `search: true`: Pierre's search field replaces the prototype's "Filter
    files" input
  - `density: "compact"`: 24px rows
  - `initialExpansion: "closed"`, and `initialExpandedPaths` from
    `expanded`
  - `gitStatus`, updated with `setGitStatus`
  - `onSelectionChange`: call `onOpen`, then deselect in a microtask, so the
    same file can open again after Back

  New `paths` go through `resetPaths(paths, { initialExpandedPaths })`,
  which keeps the open folders.

  `side-panel/files-tab.tsx` supplies the data:
  - `paths` from `files()`. When `truncated`, it shows "Showing the first
    50,000 files." above the tree.
  - `gitStatus` from `changes`: modified, added, deleted, untracked.
  - `expanded` from `ui.expanded`.
  - `onOpen` opens the file view.
  - `reefTreeOverrides` apply on the host element. The tree renders in a
    shadow root, so Tailwind can't reach it:

    | Override                                                                  | Value             |
    | ------------------------------------------------------------------------- | ----------------- |
    | `--trees-bg-override`                                                     | `--color-sidebar` |
    | `--trees-selected-bg-override`                                            | `selection`       |
    | `--trees-focus-ring-color-override`                                       | `ring`            |
    | `--trees-border-radius-override`                                          | `--radius-xl`     |
    | `--trees-font-family-override`                                            | `--font-sans`     |
    | `--trees-font-size-override`                                              | `--text-sm`       |
    | `--trees-search-bg-override`, `--trees-input-bg-override`                 | `card`            |
    | `--trees-git-modified-color-override`, `--trees-status-modified-override` | `modified`        |
    | `--trees-git-added-color-override`, `--trees-status-added-override`       | `added`           |
    | `--trees-git-deleted-color-override`, `--trees-status-deleted-override`   | `removed`         |

    Everything else keeps Pierre's theme, including its icons (`set:
    "minimal"`, `colored: false`). Report whether one icon library per
    surface still holds.

- **`workers.ts`:** a worker pool singleton: `getOrCreateWorkerPoolSingleton`, `poolSize:
    2`, a module `Worker` from `@pierre/diffs/worker/worker.js`, and
  `highlighterOptions: { theme: "pierre-dark", preferredHighlighter:
    "highlights" }`.
- **`CodeDiff`** (`code-diff.tsx`): props `fileDiff` (from
  `parseDiffFromFile`) and `label`. It renders `new FileDiff(options)` with
  these base options:
  - `diffStyle: "unified"`
  - `overflow: "scroll"` (DESIGN.md: never wrap)
  - `disableFileHeader: true`
  - `diffIndicators: "classic"`
  - `hunkSeparators: "line-info"`
    Check every option against `dist/types.d.ts` in 1.6.4.
- **`CodeFile`** (`code-file.tsx`): props `name`, `contents` and `label`.
  It renders Pierre `File` with the same theme and one gutter.
- **Diff view** (`side-panel/diff-view.tsx`):
  - `diff({ path, stage })`, or `diff({ path, commit })` for a commit's
    file.
  - Build `parseDiffFromFile(old, new)` from the text sides; a missing side
    is `null`.
  - Non-text sides show "Binary file, 12.0 KB" or "Too large to show (2.1
    MB)". Identical sides show "No changes."
  - Rendered with `CodeDiff`.
  - The meta bar (`border-b px-3 py-2 text-xs text-subtle-foreground`): the
    status letter and label, "Staged" or "Not staged".
  - The row's actions sit in the header. Staging or discarding the part
    shown goes Back.
- **File view** (`side-panel/file-view.tsx`): `read({ path })`, rendered
  with `CodeFile`.
  - `missing`: "This file no longer exists."
  - A changed file gets a "View changes ›" link button (`text-link`) in its
    meta bar.
- **Commit view:** `commit({ hash })`.
  - The head: the subject (`heading`), then author · age · short hash, then
    the body (`whitespace-pre-wrap text-xs text-subtle-foreground`).
  - A "Files" `overline` with a count, and rows that open the commit's diff.
  - `truncated`: "Showing the first N files."
- **View header** (`h-12`), from `ViewStack`:
  - Back.
  - An `h2` title: the mono path, or `Commit a41c9e2`, truncated from the
    start, in `<bdi>`.
  - The view's actions.
  - Close.

  Back returns focus to the opener: the change row, the commit row, or the
  tree item, through Pierre's focus API.

### 6.6 Add project dialog (`components/add-project/`)

- **Dialog:** `max-w-lg rounded-3xl`, `floating`, the `overlay` backdrop,
  `mt-24`. On phones it's at the top, full width, `max-h-3/4`.
  - A hidden title "Add project".
  - The description "Choose a local folder for your project."
- **Top row:**
  - "Go up one folder", disabled at the home folder.
  - A path `CommandInput`: mono, `text-base md:text-sm`, labeled "Folder
    path", starting at `~/`.
  - A primary `sm` button, "Add", with Kbd ⌘↵.
- **Listing:** `Projects.directories({ path })` for the folder part of the
  input; the rest filters.
  - Abort the request when the input changes.
  - Hidden folders show only when the filter has a `.`.
  - `isGitRoot` entries get a "Git" badge.
  - `truncated`: "Showing the first entries."
  - Empty: "No directories found."
- **Keys:**
  - ↑/↓ move.
  - Enter or Tab enters the folder.
  - Backspace, with an empty filter and the caret at the end, goes to
    `listing.parent`.
  - ⌘/Ctrl+Enter adds the folder shown.
  - Add adds an exact match if there is one, else the folder shown.
- **Errors:** the server's message. `project_exists` carries
  `ProjectExistsDetails`; validate it with `compile`, then show "<name> is
  already a project." and a secondary "Select existing project" button. Any
  edit clears the error.
- **Success:**
  - Select the project and focus its button.
  - Toast "Added <name>. Conversations can start there now."
  - Closing returns focus to the opener.

### 6.7 Settings (`components/settings/`): the prototype's look, today's settings

**Frame:**

- A Dialog (`max-w-3xl h-125`, `rounded-4xl`, `floating`) with the
  prototype's two-column layout.
- **Left nav:** `w-50 bg-sidebar border-r p-2.5`. A `heading` "Settings",
  then vertical Tabs: General, Providers, Projects, Worktrees and Devices.
  Items are `rounded-xl px-2.5 py-1.5 text-sm`; the selected one is
  `bg-selection text-foreground`.
- **Right:**
  - A head (`px-6 pt-3.5 pb-2.5`) with the section title (`title`) and an
    icon button "Close settings".
  - A scrolling body (`px-6 pb-6 overscroll-contain`) of rows. Each row is
    `flex justify-between gap-4 py-3 border-t first:border-t-0 text-sm`,
    with the label on the left (an optional description below it, in
    `text-xs text-muted-foreground`) and the control on the right.
  - Values use `text-xs text-subtle-foreground`. Machine values use mono.
  - Status dots are `size-1.5 bg-added`.
- **Controls:**
  - `SegmentedControl` (`bg-background p-0.5 rounded-2xl`; the option on
    is `bg-secondary text-foreground rounded-xl`).
  - `Switch` (off `bg-input`, on `bg-primary`; the thumb slides 200ms
    `--ease-out`).
- **Detail pages** (a provider, a sign-in, a device, adding a device) open in
  the right column through `ViewStack`, with a Back button. Esc goes back one
  page before it closes the dialog.
- **Phones:** full screen. The nav becomes a horizontally scrolling tab row
  at the top, with safe-area padding.
- **Keyboard:** opened with ⌘, it doesn't animate. Closing returns focus to
  the Settings button, or to the sidebar toggle on phones.

**Sections.** These match apps/web today. Read each component for its exact
copy and rules; don't copy its code.

| Section   | Rows and actions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | apps/web reference                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| General   | **New conversations:** "Default model and thinking", which opens the model picker (§6.3) in a Popover, with a Clear icon button. **While the agent works:** Tool execution (Parallel / Sequential), Steering messages and Follow-up messages (One at a time / All at once), as segmented controls. **Display:** Expand thinking blocks (`showThinking`) and Automatic compaction (`compaction`), as switches. Every change goes through `Settings.set`, shows at once, and rolls back with an inline error. | `components/general-settings.tsx`  |
| Providers | One row per provider: its name and a status dot with "Connected", "Not connected" or the error. Pressing it opens the provider detail page: an API key `Field` (`setApiKey`), each OAuth method as a "Sign in with …" button (`startLogin`, which opens the sign-in page), the model list with enable switches (`setEnabledModels`), "Refresh models" (`refreshModels`, reporting failed providers) and "Sign out" (`logout`).                                                                              | `components/provider-settings.tsx` |
| Sign-in   | Follows `Login { id }.value`. `running`: the event list (`info` with links, `auth_url` as an "Open sign-in page" link, `device_code` with the code in mono and a copy button, `progress`) and the current prompt (text, secret, manual code or select), sent with `answer`. `done` and `failed` end the page; `cancelled` goes back. Leaving a running sign-in calls `cancel`.                                                                                                                              | `components/provider-sign-in.tsx`  |
| Projects  | The description "Folders Alex can work in. Removing one leaves its files on disk and its conversations in the sidebar." Each row: name, mono `displayPath`, a rename (an inline `Input`, `rename`, optimistic) and a "Remove <name>" icon button (`remove`, optimistic). An "Add project" button opens §6.6.                                                                                                                                                                                                | `components/project-settings.tsx`  |
| Worktrees | Worktrees grouped by project ("Removed projects" for the rest). Each row: the conversation title (or "Conversation deleted"), the mono branch and path, and its state. Remove opens an `AlertDialog`: it calls `status({ id })` first, shows what would be lost, and asks about deleting the branch. Then `remove({ id, deleteBranch, confirmed })`. `worktree_changed` asks again with the new losses.                                                                                                     | `components/worktree-settings.tsx` |
| Devices   | "Signed in": each device's label, "This device" or its last use, and "Sign out <label>". Pressing one opens its detail page: rename (`rename`) and sign out. "Sign out everywhere" (`signOutAll`) in an `AlertDialog`, with "Includes this browser. You'll need a new owner link from your computer to sign in again." "Add a device" calls `addLink({ origin })` and shows the one-time link, a QR code (`qrcode`, rendered to a data URL in an `<img>`) and its expiry. Hide Add when `localOnly`.        | `components/devices-settings.tsx`  |

Confirmations come from apps/web: Sign out everywhere, and removing a
worktree that would lose work. They're the destructive-confirmation cases
`AGENTS.md` names. Discarding a change still never asks.

`addLink({ origin: location.origin })` passes the page's origin. The
backend uses its public URL instead when one is configured, so web2 doesn't
choose. Without a public URL, the link's base is web2's loopback origin,
which other devices can't reach. When the returned link is loopback, the
add-device page says it only works on this computer.

### 6.8 Toasts

- One `createToaster()` in the app state, and one `ToastRegion` at the top
  center: `top-3`, or `top-16` plus the safe area on phones.
- Each toast is `floating rounded-3xl px-3.5 py-2.5 text-xs` with a `Check`
  in `text-link`.
- At most three, each for about 3 seconds. They enter from
  `-translate-y-full` with opacity, 400ms `ease`, and leave upward. Polite,
  never focused.

## 7. Accessibility and agent-readiness

- **Names:** every control has one. Icon buttons are named by their
  tooltips. Landmarks: `aside` "Conversations", `main`, `aside` "Files and
  changes".
- **Machine values** (paths, SHAs, branches, ages, counts) use
  `font-mono tabular-nums`.
- **Focus return:** check every popup, dialog, drawer and `ViewStack` page.
- **Contrast:** field edges use `border-input`, and white text appears only
  on `primary`. Check both in a real browser, with Pierre's theme inside the
  panel.
- **Agents:** follow `references/agent-ready.md`. Put `data-agent-confirm` on
  Sign out everywhere and Remove worktree.

## 8. Removed and later

**Removed** (don't build them):

- "Alex" as a commit author
- "Create branch" in the branch picker
- writing a commit message from the changes
- the reason line on Needs you rows

**Later** (each needs backend work first):

- `+/−` line counts on changes
- ahead/behind, with push and pull
- voice mode (dictation over `/voice`)

Note these in `apps/web2/README.md` § "Not yet".

## 9. Tests

web2 uses Vitest with jsdom, beside each module.

- Prefer integration tests, with at most one per user-visible behavior.
- Don't test markup. Never sleep.
- Render screens against `createFixtureData()`. Its methods resolve at once,
  or on a gate the test opens. Its watchables are signals the test changes,
  to stand for server pushes.
- Wait with `findBy*`, `settle()` from `@ui-sdk/core/testing`, and `flush()`.
- Mock `components/pierre/` (`FileTree`, `CodeDiff`, `CodeFile`) at the
  module boundary, since jsdom can't run Pierre's workers or WASM. Check
  Pierre in a browser.
- Don't write tests for `components/ui/` wrappers: ui-sdk already tests the
  behavior, and the repo rules forbid styling tests. The screen tests cover
  how they're wired.

1. **Agent test** (`createAgent` from `@ui-sdk/solid/agent`):
   - Every snapshot entry has a label.
   - The snapshot contains Message, Send, the model button, Project, Current
     checkout, Branch, Files, Changes, Toggle sidebar, Settings and Add
     project.
   - `act` sets Message and presses Send. `create` gets the draft's `id`,
     the project, the model and the thinking level, and the toast shows.
   - Wrap it in `captureArtifact` and `expectNoDiagnostics`.
2. **Composer:**
   - Enter sends; Shift+Enter inserts a newline.
   - With no provider, Send is disabled and reads "Connect a provider to
     start."
   - A refused create puts the text back with the server's message.
   - A lost answer is sent again with the same `id` and `requestId` after
     the connection returns.
3. **Model picker:** ↓, →, Enter. The button shows the model and level, and
   `Settings.set` got `thinkingByModel`. Reopening shows no leftover drafts.
4. **Branch picker:**
   - In `switch` mode, a pick calls `switchBranch`; a refusal keeps the
     popover open with the reason.
   - An `elsewhere` branch is disabled.
   - In `base` mode, a pick calls nothing.
5. **Side panel:**
   - A partly staged file shows in both sections.
   - Its diff puts focus on Back.
   - Stage calls `stage` and goes back.
   - Discard calls `discard` without asking, and toasts.
   - With nothing staged, the button reads "Commit all", and ⌘↵ calls
     `createCommit({ all: true })`.
   - Commit, then Back: focus returns to the commit row.
6. **Add project:**
   - Enter goes into a folder.
   - An existing folder shows "<name> is already a project.", and "Select
     existing project" selects it.
   - Esc returns focus to the opener.
7. **Sidebar:**
   - Rows sort into the three groups.
   - A status change moves a row.
   - The Settled sentinel calls `loadOlder`.
8. **Settings:**
   - A General switch calls `Settings.set` and rolls back on refusal.
   - Removing a worktree with losses asks first. The confirming answer
     calls `remove` with the losses shown; Cancel calls nothing.
   - Sign out everywhere asks first.
   - A provider sign-in prompt sends `answer`. Leaving it calls `cancel`.
9. **Data primitives:**
   - `contract()` holds when params are defined, and releases when they
     change and on cleanup.
   - `live()` follows a `constant(...)` from `@alex/app/v1`.
   - The connection `step()` machine: backoff, retry on wake, signed out on 401.
   - Folder path helpers.

## 10. Phases and commits

Make each phase one commit, run every check in §11.1 before it, and say "No
stored data changes." in every commit message.

1. **Workspace and foundation:**
   - §3: confirm the root scripts are unchanged in effect.
   - The theme, fonts, `Document.tsx` (dark, `viewport-fit=cover`,
     `theme-color` #0a0f1d, title "Alex"), and `components/ui/` with `ViewStack`.
   - Delete the demo.
   - The docs listed in §3.
2. **Data:** the connection and primitives, the `AppData` seam with Chord
   and fixture implementations, the state memos, and test 9.
3. **Layout and sidebar:** `AppLayout`, the top bar, ConnectionBanner, the
   phone drawers, global keys, the live sidebar, the `/c/[id]` placeholder,
   and test 7.
4. **Composer and new conversation:** the shared `components/composer/`
   (composer, model picker, branch picker), then the hero, project and
   checkout pickers, sending, retry and refusal, the
   first-load motion, and tests 1–4.
5. **Side panel and Pierre:** theme, tree, diffs, files, Changes, the commit
   view, and test 5.
6. **Add project and toasts**, with test 6.
7. **Settings:** the frame and General, then Providers with sign-in, then
   Projects, Worktrees and Devices, with test 8. Split it in two commits if
   it grows past one reviewable change.
8. **Polish pass:**
   - every row of §2
   - DESIGN.md's Motion table
   - reduced motion
   - 390×844
   - focus return
   - Pierre contrast

## 11. Checks and running web2

### 11.1 Checks before every commit

```bash
npm run format
npm run format:check
npm run typecheck && npm test && npm run build   # unchanged: backend, web, app
npm run web2:check                                # typecheck, tests, build of web2
```

Don't call `apply_changes`. Nothing in this plan changes what the running
Alex serves or loads. If you call it anyway, it must report no web or server
change.

### 11.2 Running web2 against a backend

Alex keeps serving apps/web. web2 runs its own server on loopback and
proxies the backend's endpoints, so the browser sees one origin:

- **Setup:** `ALEX_BACKEND_URL` (default `http://127.0.0.1:3000`), read in
  `vite.config.ts`.
- **Hosts:** set `server.host` and `preview.host` to `127.0.0.1`. The proxy
  speaks for the owner, so it must never listen on another interface.
- **Proxy:** `server.proxy` and `preview.proxy` send these to the backend:
  - `/chord` (`ws: true`)
  - `/owner`, `/owner/session`
  - `/signin`
  - `/manifest.webmanifest` and `/icon-*.png`, only if web2 links them
- **Origin:** set `changeOrigin: true` and **rewrite `Origin` to the
  backend's origin** in the proxy's `configure` hook, on HTTP requests and on
  WebSocket upgrades (`proxyReq`, `proxyReqWs`). The backend refuses requests
  whose `Origin` isn't its own (`originAccepted` and `isForeign` in Chord's
  `node/http/admission.js`).
- **Forwarding headers:** don't add `X-Forwarded-*` (`xfwd: false`). Chord
  refuses forwarded loopback requests unless a relay vouches for them.
- **Cookie:** the owner cookie is `alex_owner_<backend port>`, scoped to the
  host. Browsers send it to web2's port on the same loopback host, so a
  sign-in through the proxy works.
- **Sign in:** run `npm run owner-link -- http://127.0.0.1:3001`. The link
  opens `/owner#…` on web2's origin, and the proxy forwards it.
- **Commands:**
  - `npm run web2 -- dev` for the dev server on port 3001.
  - `npm run web2 -- build && npm run web2 -- preview` for the built app on
    the same port, with the same proxy.
  - `npm run web2 -- dev --mode fixtures` runs with no backend.
- **Verify by hand:** the socket connects, a lost connection recovers, a
  sign-out redirects, the Pierre worker loads, and nothing is refused for
  its origin. If the backend refuses the proxied socket despite the
  rewrite, stop and report it. Don't loosen the backend.
- **Document it** in `apps/web2/README.md` § "Run against your backend", and
  in one line of `docs/configuration.md`.
- **Visual check:** compare with the prototype at 1440×900 and 390×844.
  Layout and behavior should match the prototype; sizes, colors and motion
  should match DESIGN.md; code views should match Pierre's theme.

## 12. Done when

- Every handler in the prototype's `switch (act)` works against the real
  backend, or is listed in §8.
- `grep -rE "\[[0-9.]+(px|rem)\]|#[0-9a-fA-F]{3,6}\b|transition-all|ease-in\b" apps/web2/src`
  finds nothing outside `App.css`.
- No `innerHTML`, no `localStorage`, and no hand-written widget roles.
- No `Chat`, `Transcript` or `Voice` hold.
- No file copied from `apps/web`, and no import from `apps/web`.
- `components/ui/` and `components/pierre/` import nothing from `data/`,
  `state/`, `lib/chord/` or another component group. Both of these find
  nothing:

  ```bash
  grep -rnE 'from "@/(data|state|lib/chord)' apps/web2/src/components/ui apps/web2/src/components/pierre
  grep -rn 'from "@/components/' apps/web2/src/components/ui apps/web2/src/components/pierre | grep -vE '@/components/(ui|pierre)/'
  ```

- Root `typecheck`, `test` and `build` run exactly what they ran before.
  `npm run web2:check` passes.
- The report lists:
  - the commands and their exit codes
  - whether Pierre's icons broke "one icon library per surface"
  - anything the ui-sdk, Pierre, Solid 2 or Chord docs got wrong or left
    out
