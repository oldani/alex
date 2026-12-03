// `/artifact-frame` serves one version of an HTML artifact into its sandboxed frame (`frame.ts`). The route needs the
// owner's session; it isn't a page, so Chord refuses a navigation from another site.
import { defineFacet, expectGranted, PluginError } from "@alex/app/v1";
import { Http } from "@alex/app/v1/server";
import {
  Conversations,
  CONVERSATIONS_OWNER,
} from "../conversations/contract.ts";
import { ARTIFACT_ID, ConversationArtifacts } from "./contract.ts";
import { FRAME_CSP, framePage, UNAVAILABLE_PAGE } from "./frame.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = new RegExp(ARTIFACT_ID);
const notFound = { kind: "error", status: 404 } as const;
/** The failures that mean the version doesn't exist; any other is an outage, not missing data. */
const MISSING = new Set(["conversation_not_found", "artifact_not_found"]);
const headers = {
  "Content-Security-Policy": `${FRAME_CSP}; frame-ancestors 'self'`,
  "X-Frame-Options": "SAMEORIGIN",
  "Cache-Control": "no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

export default defineFacet((_host, self) => {
  self.contribute(Http, {
    // The app's own pages show artifacts in frames from this origin.
    csp: { "frame-src": ["'self'"] },
    routes: {
      "GET /artifact-frame": async (r, ctx) => {
        const conversation = r.query.get("conversation") ?? "";
        const id = r.query.get("id") ?? "";
        const version = Number(r.query.get("version"));
        if (
          !UUID.test(conversation) ||
          !ID.test(id) ||
          !Number.isSafeInteger(version) ||
          version < 1
        )
          return notFound;
        let read: { kind: string; content: string };
        try {
          // A conversation without a row has no worker to start.
          const catalog = expectGranted(
            await ctx.get(Conversations, {}),
            ...CONVERSATIONS_OWNER,
          );
          await catalog.get({ id: conversation }, ctx);
          // Reading starts the conversation's worker if it is idle.
          const artifacts = await ctx.get(ConversationArtifacts, {
            conversation,
          });
          read = await artifacts.read({ id, version }, ctx);
        } catch (error) {
          if (error instanceof PluginError && MISSING.has(error.code))
            return notFound;
          // A worker that failed to start or crashed: the frame offers a retry.
          console.error("artifacts: frame read failed", error);
          return { kind: "html", status: 503, body: UNAVAILABLE_PAGE, headers };
        }
        // Markdown artifacts, from before HTML only, render in the app.
        if (read.kind !== "html") return notFound;
        return { kind: "html", body: framePage(read.content), headers };
      },
    },
  });
});
