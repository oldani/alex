# Alex

Alex is a web UI for a coding agent, built on pi and Chord v2. It runs on your
computer. This walkthrough starts Alex locally and sends a first message.

You need Node.js >=22.19.0 and npm 11.

## Start Alex

From the repository root, install the dependencies and start the backend and
web app:

```sh
npm ci
npm run dev
```

The terminal prints a **Dev** owner link at `http://localhost:5173/owner#…`.

## Sign in

An owner link gives control of Alex and of the tools on your computer.
Keep the link private.

Open the printed **Dev** link. The browser signs in and shows Alex.
Each link works once and expires after ten minutes.
To get a new link, run this command in another terminal:

```sh
npm run owner-link -- http://localhost:5173
```

## Send a message

Open **Settings → Providers** and connect Anthropic with an API key or a subscription, or OpenAI Codex with
your ChatGPT subscription. Respect your provider's terms.

Choose a model and send a message. The conversation opens and shows the answer.
Without a project, Alex uses a private scratch folder.

## Next steps

- [Run and manage Alex](docs/operations.md): production, phones, and recovery.
- [Configuration](docs/configuration.md): commands, environment variables, and files.
- [Architecture](docs/architecture.md): how the pieces fit and why.
- [Repository rules](AGENTS.md): conventions and checks for changes.
- [Web workspace](apps/web/README.md): the frontend.
- [Roadmap](docs/roadmap.md): planned work.
