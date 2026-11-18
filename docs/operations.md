# Run and manage Alex

These guides assume that you installed the dependencies with `npm ci`.
[Configuration](configuration.md) lists every variable and file.

Anyone with an owner link controls Alex and can run tools on your computer.
Protect owner links, `auth.json`, `owner-key`, and backups like passwords.

## Run the built app

1. Copy `apps/backend/.env.example` to `apps/backend/.env`, and set the values
   you need.
2. Build the app with `npm run build`.
3. Start the server with `npm start`.
4. Open the printed `http://127.0.0.1:3000/owner#…` link.

On a machine without a screen, run `npm run owner-link`, or read the newest
token from `<ALEX_HOME>/owner-token.txt`.

`npm start` runs Alex under a small supervisor,
`apps/backend/scripts/supervisor.ts`. When Alex applies a change to its own
base code, the supervisor restarts the server, and the new server prints no new
owner link. If a restarted server fails to start, the supervisor prints
`Alex failed to start` and exits. Fix the error, then run `npm start` again.
A server that crashes after it started isn't restarted either.

## Change Alex with Alex

Work on Alex in a conversation whose project is this checkout:

1. Edit and test, as for any project.
2. The agent calls `apply_changes`. It typechecks, then rebuilds the web app,
   reloads changed plugins, or restarts the server, whichever the change
   needs. A failed check applies nothing, and the agent can fix it and call
   the tool again.
3. If the web app was rebuilt, every open page and installed app reloads onto
   it within about a second, or as soon as it's opened again.

After pulling changes or editing while Alex was stopped, run `npm run build`,
then `npm start`.

## Open Alex on a phone

Alex is not a multi-user sandbox. Keep `HOST` on loopback, and never use
Tailscale Funnel. Never give access to someone you wouldn't trust with a shell.

If Tailscale is signed in on both devices:

1. Set `ALEX_PUBLIC_URL=https://<pc>.<tailnet>.ts.net` in `apps/backend/.env`.
2. Run `npm run build`, then `npm start`.
3. In another terminal, run `tailscale serve --bg 3000`.
4. Open the printed HTTPS owner link on the phone.

To sign in another browser later, open **Settings → Devices**, choose **Add**,
and scan the QR code.

To use another HTTPS reverse proxy, forward it to `127.0.0.1:3000` and keep the
external Host header. Set `ALEX_PUBLIC_URL` to the proxy's origin, and add any
other host names to `ALEX_ALLOWED_HOSTS`.

## Connect a provider

Open **Settings → Providers** and choose a provider. Paste an API key, or
choose its sign-in and follow the provider's steps. Alex offers OpenAI Codex,
Anthropic, OpenCode Zen, OpenCode Go, OpenRouter, xAI, DeepSeek, Meta, and
Vercel AI Gateway.

Alex ignores environment variables. It also saves a key without checking it,
so a wrong key shows as an error on the first message that uses it.

If the sign-in can't reach the localhost callback, as on a phone, paste the
code or the final redirect address. OpenRouter, Anthropic, and OpenAI Codex
accept either one. xAI and Meta show a device code and a verification link
instead.

If **Providers** reports an invalid external edit, fix
`<ALEX_HOME>/auth.json`. Alex keeps using the last good credentials until you
do.

## Remove missing projects

Open **Settings → Projects**. A project whose folder is gone shows **Folder not
found**. To remove one project, choose the remove button on its row. To remove
every missing project, choose **Remove all missing**. Alex leaves the folder on
disk and keeps the project's conversations in the sidebar.

## Sign out devices

To sign out one browser, open **Settings → Devices** and choose the sign-out
button on its row. Other browsers stay signed in.

**Sign out all devices** also signs out the current browser. To sign in again,
run `npm run owner-link` on the computer.
