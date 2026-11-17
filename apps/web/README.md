# Web workspace

The web app uses Vite, React, Tailwind v4, and shadcn with Base UI, the Rhea
style, Zinc base colors, and a Teal theme. [Architecture](../../docs/architecture.md)
explains the backend that it talks to.

## Development proxy

`vite.config.ts` proxies `/chord`, `/owner`, `/signin`, and `/signout` to
`http://127.0.0.1:3000` with fixed relay headers. The browser therefore keeps
the `http://localhost:5173` origin and its cookies. In production, the backend
serves the built app on one origin.

## Chord client

`src/lib/chord.ts` owns the client host and the `/chord` WebSocket.
`HostProvider` makes the host available to `useHold` and `useWatch`. Import
contracts from `@plugins/<feature>/contract`, which maps to
`apps/backend/plugins/<feature>/contract.ts`.

`src/lib/reconnect.ts` retries with a backoff from 250 ms to five seconds. It
retries at once when the tab wakes or comes back online. A lost owner cookie
redirects to `/signin`. A contract mismatch reloads the page once, and a
`sessionStorage` flag prevents a reload loop.

## Rules that are easy to break

- The sidebar and search must never start a worker. Hold `Chat` only for an
  open conversation.
- Chord 1.5.2 has no disabled `useHold`. Use `useOptionalHold`, so that a
  new-chat draft never opens a worker.
- The catalog's retry method is `retryWorker`, because Chord reserves `retry`.
- A failed hold doesn't prove that a conversation was deleted. Check the
  catalog's `get`.
- Render search snippet matches as text inside `<mark>`, never as HTML.

## Settings

`settings-modal.tsx` composes shadcn's `Dialog` and `Sidebar`. Pages group
shadcn `Item` rows in `SettingsGroup` cards from `settings-section.tsx`.

From 768 px wide, settings open in an 880 × 640 dialog with the sections in a
sidebar. A phone gets the whole screen, first with the section list and then
with the open section. Section pages open detail pages, such as one provider or
its sign-in, through `useSettingsNav`. The back button and Escape go back one
page. Leaving a sign-in page cancels a sign-in that is still running.

Disconnecting a provider and signing out every device ask for confirmation.
Removing a project and signing out another device don't.

## Conversation transcript

Assistant text, thinking, and tool blocks sit close together; owner messages
have extra space before them to distinguish turns. Copy actions sit just below
the message text. Both owner and assistant messages can be copied; copying an
owner message copies its text, not its image attachments. Owner message actions
appear on hover or keyboard focus, and stay visible on touch screens.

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

The service worker caches hashed scripts. It never caches HTML or sign-in
pages, because each navigation needs an owner check and a fresh CSP nonce.
Alex has no offline data store.
