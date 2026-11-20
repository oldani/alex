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
4. Open the printed owner link. By default it uses `http://127.0.0.1:3000`.

To stop a foreground server, press **Ctrl+C** in the terminal where you ran
`npm start`. To start it again, run `npm start` from the repository root.

On a machine without a screen, run `npm run owner-link`, or read the newest
token from `<ALEX_HOME>/owner-token.txt`.

`npm start` runs Alex under a small supervisor,
`apps/backend/scripts/supervisor.ts`. When Alex applies a change to its own
base code, the supervisor restarts the server, and the new server prints no new
owner link. If a restarted server fails to start, the supervisor prints
`Alex failed to start` and exits. Fix the error, then run `npm start` again.
A server that crashes after it started isn't restarted either.

## Manage the macOS background service

These commands are for the macOS setup with
`~/Library/LaunchAgents/local.alex.plist` already installed and
`HOST=127.0.0.1` and `PORT=3210` set in `apps/backend/.env`.
The agent starts Alex at login and keeps it running after Terminal closes.
Use the LaunchAgent or `npm start`, not both: they use the same data directory.

**Stop Alex** (this disconnects the desktop and phone):

```sh
launchctl bootout "gui/$(id -u)/local.alex"
```

This unloads the service for the current login without deleting the plist or
your data. Alex can start again at the next login.

**Start Alex again** after stopping it:

```sh
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/local.alex.plist"
```

**Check status**:

```sh
launchctl print "gui/$(id -u)/local.alex"
curl -fsS http://127.0.0.1:3210/manifest.webmanifest
```

If startup fails, check `~/Library/Logs/Alex/stderr.log`. Keep
`stdout.log` private because it can contain owner links.
If you need a fresh local sign-in link, run
`npm run owner-link -- http://127.0.0.1:3210` from the repository root.

## Change Alex with Alex

Work on Alex in a conversation whose project is this checkout:

1. Edit and test, as for any project.
2. The agent calls `apply_changes`. It typechecks, then rebuilds the web app,
   reloads changed plugins, or restarts the server, whichever the change
   needs. A failed check applies nothing, and the agent can fix it and call
   the tool again.
3. If the web app was rebuilt, every open page and installed app reloads onto
   it at once, or as soon as it's opened again.

After pulling changes or editing while Alex was stopped, run `npm run build`,
then start Alex the same way you normally do. To restart an already running
LaunchAgent, stop it with `bootout` first, then start it with `bootstrap`.

## Open Alex on a phone

Alex is not a multi-user sandbox. Keep `HOST` on loopback, and never use
Tailscale Funnel. Never give access to someone you wouldn't trust with a shell.

If Tailscale is signed in on both devices:

1. Set `ALEX_PUBLIC_URL=https://<pc>.<tailnet>.ts.net` in `apps/backend/.env`.
2. Run `npm run build`, then start Alex using your usual method.
3. Run `tailscale serve --bg http://127.0.0.1:3210` for the LaunchAgent setup.
   For the default port, use `3000` instead. If the CLI asks you to enable
   Serve, follow its link and rerun the command.
4. On the Mac, open **Settings → Devices → Add** in Alex and scan the QR
   code on your phone. Or generate a private HTTPS sign-in link with
   `npm run owner-link` from the repository root.

To install the app, use **Share → Add to Home Screen** in Safari on iPhone,
or **Install app** / **Add to Home screen** in Chrome on Android. On desktop
Chrome, use the install icon in the address bar.

The host must stay awake and connected to Tailscale for phone access.
Stopping Alex does not remove the Serve proxy. When Alex is back on the same
port, the same HTTPS address works again. Check the proxy with
`tailscale serve status`.

To use another HTTPS reverse proxy, forward it to Alex's configured loopback
port and keep the external Host header. Set `ALEX_PUBLIC_URL` to the proxy's
origin, and add any other host names to `ALEX_ALLOWED_HOSTS`.

## Hands-free mode

On the Mac, hands-free needs Apple silicon, macOS 15 or later, and the Xcode
command line tools (`xcode-select --install`). On your phone, open Alex over
HTTPS (for example, through Tailscale Serve) so the browser can use the
microphone.

Tap **Hands-free** next to **Send** in a conversation. Allow microphone
access and keep the page visible. The first use builds the helper,
downloads about 1 GB of models, and compiles them for the Neural Engine.
This can take several minutes. The composer shows what is preparing.

Speak in English or Spanish. After you pause, check the text above the
composer or tap **Cancel**. You can keep talking to add to the same message.
After the run, Alex reads its short final answer in English. You can talk
over the answer or tap **Stop**. Say **repeat** to hear the last answer again,
or **stop** to stop a running agent.

To reclaim disk space, stop Alex, then delete `~/.alex/voice` and
`~/.alex/cache/voice` (or the same paths under your configured `ALEX_HOME`).
Core ML may also keep compiled models under `~/Library/Caches/alex-voice`.
The next use rebuilds and downloads what is missing.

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
