# Web workspace

The web app uses Vite, React, Tailwind v4, and shadcn with Base UI, the Rhea
style, Zinc base colors, and a Teal theme. Existing components retain Alex-specific
behavior while using Rhea's visual styles. [Architecture](../../docs/architecture.md) explains the
backend it talks to.

## Development proxy

`vite.config.ts` proxies `/chord`, `/owner`, `/signin`, and `/signout` to
`http://127.0.0.1:3000` with fixed relay headers, so the browser keeps the
`http://localhost:5173` origin and cookies. In production, the backend serves
the built app on one origin.

## Chord client

`src/lib/chord.ts` owns the client host and the `/chord` WebSocket.
`HostProvider` makes the host available to `useHold` and `useWatch`.

Import contracts from `@plugins/<feature>/contract`, which maps to
`apps/backend/plugins/<feature>/contract.ts`.

`src/lib/reconnect.ts` retries with backoff from 250 ms to five seconds and
retries at once when the tab wakes or comes back online. A lost owner cookie
redirects to `/signin`. A contract mismatch reloads the page once, and a
`sessionStorage` flag prevents a reload loop.

## Rules that are easy to break

- The sidebar and search must never start a worker. Hold `Chat` only for an
  open conversation.
- Chord 1.5.2 has no disabled `useHold`. Use `useOptionalHold`, so a new-chat
  draft never opens a worker.
- The catalog's retry method is `retryWorker`, because Chord reserves `retry`.
- A failed hold does not prove deletion. Check the catalog's `get`.
- Render search snippet matches as text inside `<mark>`, never as HTML.

## Model choice

The composer starts with **Model** and **Thinking** placeholders unless you saved
defaults in **Settings → General**. Choose both before sending; a model without
reasoning uses **Off** automatically. An unavailable default stays unavailable:
Alex never substitutes another model. Cycling models is an explicit choice.

The model picker searches provider names, model names, and model IDs. Groups use
provider display names and stay in registry order, including while searching.
Thinking remains a separate picker.

Default model and thinking are optional. Choose **Choose for each
conversation** in the default model menu to blank both.

## Settings

`settings-modal.tsx` is a navigation stack. On a phone it opens on the section
list, and each page slides in from the trailing edge; the back button, Escape,
or a swipe from the leading edge leaves one page at a time. From 768 px wide the
sections sit in a sidebar beside the open one, in an 880 × 640 dialog. Section
pages (`*-settings.tsx`) push detail pages through `useSettingsNav`, and the
open section is kept in page state so settings reopen where they were.

Removing a project and signing out another device take one tap. The row
disappears and a toast offers **Undo** for five seconds; the call runs when the
toast ends, another removal starts, or settings close (`use-undo.ts`).
Disconnecting a provider and signing out every device still ask first.

Provider sign-in is a page in the stack, not a dialog. It shows the provider's
sign-in link and a field for the pasted code or page address, or a device code,
and leaving the page cancels a sign-in that is still running.

## Keyboard shortcuts

Ctrl replaces ⌘ on Windows and Linux. Shortcuts pause while another overlay is
open.

| Action          | Keys      |
| --------------- | --------- |
| New chat        | ⌘N or ⌘⇧O |
| Command palette | ⌘K        |
| Toggle sidebar  | ⌘B        |
| Focus composer  | ⌘L        |
| Choose project  | ⌘P or ⌘⇧P |
| Cycle model     | ⌘⇧M       |
| Cycle thinking  | ⌘⇧T       |
| Add project     | ⌘⇧N       |
| Toggle theme    | d         |

## PWA

The service worker precaches hashed assets but never HTML or sign-in pages,
because each navigation needs an owner check and a fresh CSP nonce. There is no
offline data store.
