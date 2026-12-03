import { Mcp, MCP_OWNER, type ServerConfigInput } from "@plugins/mcp/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, grantedOf, ready, type Chord } from "./chord";

export type McpData = ReturnType<typeof chordMcp>;
type Upsert = {
  previous: string | null;
  name: string;
  enabled: boolean;
  config: ServerConfigInput;
};
export type ImportResult = {
  added: string[];
  skipped: { name: string; reason: string }[];
};
export type { ServerView, Instance, SignIn } from "@plugins/mcp/contract";

/** The owner's MCP servers: their configuration (secrets as keys), instances and sign-ins. */
export function chordMcp(chord: Chord) {
  const held = contract(chord, Mcp, () => ({}));
  // The page is always an owner: its members come once the reference is live and granted them.
  const members = grantedOf(held, ...MCP_OWNER);
  const ref = () => ready(members);
  return {
    servers: createLive(() => members()?.servers),
    instances: createLive(() => members()?.instances),
    signIns: createLive(() => members()?.signIns),
    upsert: async (change: Upsert) => (await ref()).upsert(change, context()),
    remove: async (name: string) => (await ref()).remove({ name }, context()),
    setEnabled: async (name: string, enabled: boolean) =>
      (await ref()).setEnabled({ name, enabled }, context()),
    importJson: async (text: string): Promise<ImportResult> =>
      (await ref()).importJson({ text }, context()),
    restart: async (name: string) => (await ref()).restart({ name }, context()),
    /** Starts signing in to `server` from this page: a redirect URL to open, or signed in at once. */
    signIn: async (server: string) =>
      (await ref()).signIn({ server, origin: location.origin }, context()),
    paste: async (id: string, redirectUrl: string) =>
      (await ref()).paste({ id, redirectUrl }, context()),
    cancelSignIn: async (id: string) =>
      (await ref()).cancelSignIn({ id }, context()),
    signOut: async (name: string) => (await ref()).signOut({ name }, context()),
  };
}
