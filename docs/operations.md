# Run and manage Alex

These tasks assume that you installed the dependencies with `npm ci`.
[Configuration](configuration.md) lists every variable and file.

Anyone who claims an owner link controls Alex and can run tools on your computer.
Protect owner links, `auth.json`, `owner-key`, and backups like passwords.

## Run the built app

1. Copy `apps/backend/.env.example` to `apps/backend/.env` and set the values
   you need.
2. Build the app with `npm run build`.
3. Start the server with `npm start`.
4. Open the printed `http://127.0.0.1:3000/owner#…` link.

On a headless machine, read the newest link token from
`<ALEX_HOME>/owner-token.txt`, or run `npm run owner-link`.

If you change `PORT` for development, also change the proxy target in
`apps/web/vite.config.ts`.

## Open Alex on a phone

Alex is not a multi-user sandbox. Keep `HOST` on loopback, never use Tailscale
Funnel, and never give access to someone you would not trust with a shell.

With Tailscale signed in on both devices:

1. Set `ALEX_PUBLIC_URL=https://<pc>.<tailnet>.ts.net` in `apps/backend/.env`.
2. Run `npm run build`, then `npm start`.
3. In another terminal, run `tailscale serve --bg 3000`.
4. Open the printed HTTPS owner link on the phone.

To sign in another browser later, open **Settings → Devices**, choose **Add**,
and scan the QR code.

For another HTTPS reverse proxy, forward to `127.0.0.1:3000`, keep the external
Host header, and set `ALEX_PUBLIC_URL` to the proxy's origin. Add other host
names to `ALEX_ALLOWED_HOSTS`.

## Connect providers

Open **Settings → Providers** and choose a provider under **Available**. Paste
an API key, or choose its sign-in to follow the provider's steps on a page of
its own. A saved API key or sign-in is the only way to
connect: Alex ignores environment variables. Alex saves a key without checking
it, so a wrong key shows as an error on the first message that uses it.
Connected providers appear first, including sign-ins that need reconnecting.

Alex offers OpenAI Codex, Anthropic, OpenCode Zen, OpenCode Go, OpenRouter,
xAI, DeepSeek, Meta, and Vercel AI Gateway, in that order within each section.
OpenCode Zen and Go keep separate saved credentials.

OpenRouter, Anthropic, and OpenAI Codex sign-in accept a pasted code or final
redirect address if the localhost callback cannot be reached, such as on a phone.
xAI and Meta sign-in show a device code and a verification link.

Before starting a conversation, choose a model and thinking level, or save
defaults in **Settings → General**. See
[Model choice](../apps/web/README.md#model-choice).

If **Providers** reports an invalid external edit, fix `<ALEX_HOME>/auth.json`.
Alex keeps using the last good credentials until you do.

## Manage projects

**Settings → Projects** lists every project with its folder, whether it is a
git repository, and when it was last used. A project whose folder is gone shows
**Folder not found**. The remove button on a row takes that project out of Alex,
and **Remove all missing** does the same for every project whose folder is gone;
**Undo** brings them back for five seconds. The folder on disk is untouched, and
the project's conversations stay in the sidebar. **Add** opens the folder
browser.

## Sign out devices

To sign out one browser, open **Settings → Devices** and tap the sign-out
button on its row. Its connection closes when the **Undo** toast ends, after
five seconds or when you close settings. Other browsers stay signed in.

**Sign out all devices** also signs out your current browser.
To sign in again, run `npm run owner-link` on the computer.
