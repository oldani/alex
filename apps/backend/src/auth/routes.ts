import { HttpFailure, type HttpContribution } from "@earendil-works/chord/http";
import { compile, obj, str } from "@earendil-works/pi-schema";
import { type OwnerAccess, deviceLabel } from "./owner-access.ts";
const tokenCheck = compile(obj({ token: str({ maxLength: 256 }) }));
const proofCheck = compile(obj({ challenge: str(), proof: str() }));
export function authRoutes(
  access: OwnerAccess,
  port: number,
  revoke: (device: string) => void,
): HttpContribution["routes"] {
  const page = (nonce: string, claim: boolean) =>
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in to Alex</title><link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon-192.png"><style>html{font:16px system-ui;color-scheme:light dark}body{max-width:32rem;margin:3rem auto;padding:1rem}form{display:flex;flex-wrap:wrap;gap:1rem}label{flex:1;min-width:12rem}input,button{font:inherit}input{box-sizing:border-box;width:100%}</style><body><h1>Sign in to Alex</h1><p>Use the owner link printed on your computer, or paste its token below.</p><form id="signin"><label>Owner token <input name="token" required autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="256"></label><button>Sign in</button></form><p id="error" role="alert"></p><script nonce="${nonce}">const form=document.getElementById('signin');async function signIn(token){const button=form.querySelector('button');button.disabled=true;try{const response=await fetch('/owner',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token}),redirect:'manual'});if(response.type==='opaqueredirect'||response.status===303)location.replace('/');else document.getElementById('error').textContent='This link expired or was already used. Generate a new owner link on your computer.';}catch{document.getElementById('error').textContent='Unable to reach Alex. Check your connection and try again.';}finally{button.disabled=false;}}form.onsubmit=event=>{event.preventDefault();signIn(form.elements.token.value)};${claim ? "const token=location.hash.slice(1);history.replaceState(null,'','/owner');if(token)signIn(token);" : ""}</script></body></html>`;
  return {
    "GET /owner": {
      public: true,
      page: true,
      handler: async (r) => ({ kind: "html", body: page(r.nonce, true) }),
    },
    "GET /signin": {
      public: true,
      page: true,
      handler: async (r) => ({ kind: "html", body: page(r.nonce, false) }),
    },
    "POST /owner": {
      public: true,
      handler: async (r) => {
        const body = await r.json(4096);
        if (!tokenCheck.check(body) || !access.claim(body.token))
          return { kind: "error", status: 403 };
        return {
          kind: "redirect",
          status: 303,
          to: "/",
          headers: {
            "Set-Cookie": await access.newSession(
              port,
              r.provenance.kind === "remote",
              deviceLabel(r.headers.get("user-agent") ?? ""),
            ),
          },
        };
      },
    },
    // The reconnect loop's sign-out check: 401 once this device's session has ended.
    "GET /owner/session": async (r) =>
      access.session(r, port)
        ? { kind: "json", value: { signedIn: true } }
        : { kind: "error", status: 401 },
    "POST /signout": async (r) => {
      const session = access.session(r, port);
      if (session) {
        await access.signOut(session.id);
        revoke(session.id);
      }
      return {
        kind: "redirect",
        status: 303,
        to: "/signin",
        headers: {
          "Set-Cookie": access.clearCookie(
            port,
            r.provenance.kind === "remote",
          ),
        },
      };
    },
    "POST /owner/mint/challenge": {
      public: true,
      handler: async (r) => {
        if (r.provenance.kind !== "local")
          return { kind: "error", status: 403 };
        return { kind: "json", value: { challenge: access.issueChallenge() } };
      },
    },
    "POST /owner/mint": {
      public: true,
      handler: async (r) => {
        if (r.provenance.kind !== "local")
          return { kind: "error", status: 403 };
        const body = await r.json(4096);
        if (!proofCheck.check(body))
          throw new HttpFailure(400, "Invalid proof");
        if (!access.proveLocal(body.challenge, body.proof, port))
          return { kind: "error", status: 403 };
        return { kind: "json", value: { token: access.issueToken().token } };
      },
    },
  };
}
