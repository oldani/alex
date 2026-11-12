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

## Use environment credentials

Set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` before you start Alex.
Credentials saved in **Settings → Providers** take precedence.

If a subscription login cannot reach its localhost callback, paste the code or
the final redirect address into the login dialog.
If **Providers** reports an invalid external edit, fix `<ALEX_HOME>/auth.json`.
Alex keeps using the last good credentials until you do.

## Sign out devices

To sign out one browser, open **Settings → Devices** and sign out that device.
Its connection closes at once. Other browsers stay signed in.

**Sign out all devices** also signs out your current browser.
To sign in again, run `npm run owner-link` on the computer.

## Rebuild the search index

Don't delete SQLite files while Alex runs. Deleting the database alone does not
rebuild the index.

1. Open **Settings → General**.
2. Click **Rebuild search index** and wait for the progress to finish.

The rebuild scans every conversation, including stopped ones, and resumes after
a server restart. Alex skips a conversation whose worker cannot start.
