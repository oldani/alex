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

To sign in another browser later, open **Settings → Devices**, click
**Create sign-in link**, and scan the QR code.

For another HTTPS reverse proxy, forward to `127.0.0.1:3000`, keep the external
Host header, and set `ALEX_PUBLIC_URL` to the proxy's origin. Add other host
names to `ALEX_ALLOWED_HOSTS`.

## Connect providers

Open **Settings → Providers**. Connected providers appear first, including saved
credentials that need reconnecting. Under **Available**, choose **Add API key**
to open the inline key form, or use the provider's sign-in action.
The muted variable name is an alternative way to connect at startup.

Alex offers OpenAI Codex, Anthropic, OpenCode Zen, OpenCode Go, OpenRouter,
xAI, DeepSeek, Meta, and Vercel AI Gateway, in that order within each section.
OpenCode Zen and Go keep separate saved credentials. Saving an API key verifies
it with a one-token request to the provider's cheapest paid input model (or its
first model if none are paid), avoiding free-model rate limits and routers.

Before starting a conversation, choose a model and thinking level, or save defaults
in **Settings → General**. The model picker searches provider names, model names,
and model IDs. An unavailable default never switches to another model.

## Use environment credentials

Set `ANTHROPIC_API_KEY`, `OPENCODE_API_KEY`, `OPENROUTER_API_KEY`,
`XAI_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY`, or `AI_GATEWAY_API_KEY`
before you start Alex. `OPENCODE_API_KEY` connects both OpenCode Zen and Go;
each validates the key separately. Credentials saved in **Settings → Providers**
take precedence.

OpenRouter, Anthropic, and OpenAI Codex sign-in accept a pasted code or final
redirect address if the localhost callback cannot be reached, such as on a phone.
xAI and Meta sign-in show a device code and a verification link.
If **Providers** reports an invalid external edit, fix `<ALEX_HOME>/auth.json`.
Alex keeps using the last good credentials until you do.

## Sign out devices

To sign out one browser, open **Settings → Devices** and sign out that device.
Its connection closes at once. Other browsers stay signed in.

**Sign out all devices** also signs out your current browser.
To sign in again, run `npm run owner-link` on the computer.
