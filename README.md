# Alex

Alex is a web UI for a coding agent, built on pi and Chord v2. It runs on your
computer and serves the UI to your browser.

Anyone with an owner link controls Alex and can run tools on your computer.
Alex isn't a multi-user sandbox. Protect owner links, `auth.json`,
`owner-key`, and backups like passwords.

You need Node.js 22.19.0 or later and npm 11.

## Start Alex

1. From the repository root, install the dependencies and build the web app:

   ```sh
   npm ci
   npm run build
   ```

2. Optional: to change the port or the data directory, copy
   `apps/backend/.env.example` to `apps/backend/.env` and edit it. The file
   lists every variable with its default.
3. Start Alex:

   ```sh
   npm start
   ```

   The terminal prints an owner link at `http://127.0.0.1:3000/owner#…`.

4. Open the link. The browser signs in and shows Alex.

Each owner link works once and expires after ten minutes. To get a new link,
run `npm run owner-link` in another terminal.

After you pull changes, run `npm run build` again before you start Alex.

## Send a message

1. Connect a provider in **Settings → Providers**. Respect your provider's
   terms.
2. Choose a model and a thinking level, and send a message.

Without a project, Alex works in a private scratch folder. To work on a
repository, add it as a project.

## Keep Alex running on macOS

A LaunchAgent starts Alex at login and keeps it running after you close the
terminal. Use the LaunchAgent or `npm start`, not both, because both use the
same data directory.

1. Save this file as `~/Library/LaunchAgents/local.alex.plist`. Replace
   `/path/to/alex` with your checkout, `/path/to/node` with the output of
   `which node`, and `YOU` with your user name.

   ```xml
   <?xml version="1.0" encoding="UTF-8"?>
   <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
   <plist version="1.0">
   <dict>
   	<key>Label</key>
   	<string>local.alex</string>
   	<key>ProgramArguments</key>
   	<array>
   		<string>/path/to/node</string>
   		<string>scripts/supervisor.ts</string>
   		<string>src/server.ts</string>
   	</array>
   	<key>WorkingDirectory</key>
   	<string>/path/to/alex/apps/backend</string>
   	<key>EnvironmentVariables</key>
   	<dict>
   		<key>PATH</key>
   		<string>/path/to/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
   	</dict>
   	<key>RunAtLoad</key>
   	<true/>
   	<key>KeepAlive</key>
   	<dict>
   		<key>SuccessfulExit</key>
   		<false/>
   	</dict>
   	<key>ThrottleInterval</key>
   	<integer>10</integer>
   	<key>StandardOutPath</key>
   	<string>/Users/YOU/Library/Logs/Alex/stdout.log</string>
   	<key>StandardErrorPath</key>
   	<string>/Users/YOU/Library/Logs/Alex/stderr.log</string>
   </dict>
   </plist>
   ```

   The `PATH` must include the folder that holds `node`, because the agent's
   tools run `npm`, `git`, and other commands.

2. Create the log folder, and start the service:

   ```sh
   mkdir -p ~/Library/Logs/Alex
   launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/local.alex.plist
   ```

3. Get a sign-in link. If you set another `PORT` in `.env`, use that port:

   ```sh
   npm run owner-link -- http://127.0.0.1:3000
   ```

To manage the service, use these commands:

```sh
# Stop Alex. It starts again at the next login.
launchctl bootout "gui/$(id -u)/local.alex"

# Start Alex again.
launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/local.alex.plist

# Check the status.
launchctl print "gui/$(id -u)/local.alex"
```

To restart Alex, stop it and then start it. If startup fails, read
`~/Library/Logs/Alex/stderr.log`. Keep `stdout.log` private, because it can
contain owner links.

## Open Alex on your phone

Keep `HOST` on loopback, and never use Tailscale Funnel. Never give access to
someone you wouldn't trust with a shell on your computer.

To connect a phone over Tailscale, sign in to Tailscale on both devices, and
then:

1. In `apps/backend/.env`, set
   `ALEX_PUBLIC_URL=https://<computer>.<tailnet>.ts.net`.
2. Run `npm run build`, and start or restart Alex.
3. Run `tailscale serve --bg http://127.0.0.1:3000`, with your port if you
   changed it. If the command asks you to enable Serve, follow its link, and
   run the command again.
4. In Alex on the computer, open **Settings → Devices → Add**, and scan the QR
   code with your phone.

The computer must stay awake and connected to Tailscale. Serve keeps working
when Alex restarts on the same port. To check Serve, run
`tailscale serve status`.

To use another HTTPS reverse proxy instead, forward it to Alex's loopback port
and keep the external Host header. Set `ALEX_PUBLIC_URL` to the proxy's
origin, and add any other host names to `ALEX_ALLOWED_HOSTS`.

## Fix problems

- **The start fails with `... is a stale lock file`.** One backend runs per
  data directory, and a hard kill leaves its lock behind. Make sure that no
  Alex backend runs, and then delete the file that the error names.
- **Alex stopped after an update.** `npm start` runs Alex under a supervisor,
  which restarts the server when Alex changes its own code. If the new server
  fails to start, or a running server crashes, the supervisor exits. Fix the
  error, and start Alex again.
- **A conversation misbehaves.** Its worker log is in
  `~/.alex/logs/conversation-<id>.log`.

## Change Alex with Alex

Open a conversation whose project is this checkout. Edit and test as in any
project, and then let the agent call `apply_changes`. The tool applies the
change to the running Alex. If the web app changed, open pages reload onto the
new build.

## Learn more

- [Architecture](docs/architecture.md): how the pieces fit and why.
- [Behavior](docs/behavior.md): what you see and do, by area.
- [Storage](docs/storage.md): what Alex stores and how stored data migrates.
- [Repository rules](AGENTS.md): conventions and checks for changes.
- [Web workspace](apps/web/README.md): the frontend.
