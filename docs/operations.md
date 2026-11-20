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
