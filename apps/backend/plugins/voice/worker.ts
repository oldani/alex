import { defineFacet, local, method, obj, requireOwner } from "@alex/app/v1";
import { withoutAbortSignal } from "@alex/app/v1/node";
import { Extensions } from "@alex/app/v1/worker";
import type { Extension } from "@earendil-works/pi-durable";
import { Voice } from "./contract.ts";
import { handsFreeExtension } from "./prompt.ts";

const VoiceData = local("alex.voice-data", {
  version: 1,
  params: {},
  members: { hold: method(obj({})), unhold: method(obj({})) },
});

export default defineFacet((host) => {
  host.serve(VoiceData, (_, self) => {
    let holders = 0;
    const extensions = self.writable<Readonly<Record<string, Extension>>>({});
    self.contribute(Extensions, extensions);
    return {
      hold: async () => {
        if (++holders === 1)
          extensions.set({ "alex.voice": handsFreeExtension() });
        return null;
      },
      unhold: async () => {
        if (holders > 0 && --holders === 0) extensions.set({});
        return null;
      },
    };
  });
  host.serve(Voice, (_, principal, self) => {
    requireOwner(principal);
    const data = self.get(VoiceData, {});
    self.open(
      async (ctx) => {
        await data.hold({}, withoutAbortSignal(ctx));
        return null;
      },
      async (_, _reason, ctx) => {
        await data.unhold({}, ctx);
      },
    );
    return { variant: "owner", members: {} };
  });
});
