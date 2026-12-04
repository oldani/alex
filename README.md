# Alex

Alex is a web UI for a coding agent, built on pi and Chord v2. It runs on your
computer. This walkthrough starts Alex locally and sends a first message.

You need Node.js >=22.19.0 and npm 11.

## Start Alex

From the repository root, install the dependencies, build the web app, and
start Alex:

```sh
npm ci
npm run build
npm start
```

The terminal prints an owner link at `http://127.0.0.1:3000/owner#…`.

## Sign in

An owner link gives control of Alex and of the tools on your computer.
Keep the link private.

Open the printed link. The browser signs in and shows Alex.
Each link works once and expires after ten minutes.
To get a new link, run this command in another terminal:

```sh
npm run owner-link
```

## Send a message

Connect a provider in **Settings → Providers**. Respect your provider's terms.

Choose a model and thinking level, then send a message. The conversation opens and shows the answer.
Without a project, Alex uses a private scratch folder.

## Change Alex

Use Alex to work on Alex. Open a conversation in this checkout, then edit, test,
and let the agent call `apply_changes`. It applies the change to the running
Alex. If the web app changed, open pages reload onto the new build.

## Next steps

- [Run and manage Alex](docs/operations.md): start and stop the macOS
  background service, connect a phone over Tailscale, and recover access.
- [Configuration](docs/configuration.md): commands, environment variables, and files.
- [Architecture](docs/architecture.md): how the pieces fit and why.
- [Behavior](docs/behavior.md): what the owner sees and does, by area.
- [Repository rules](AGENTS.md): conventions and checks for changes.
- [Web workspace](apps/web/README.md): the frontend.
