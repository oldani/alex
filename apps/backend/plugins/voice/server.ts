import { Buffer } from "node:buffer";
import { compile, defineFacet, local } from "@alex/app/v1";
import { Http, requireHttpOwner, ServerInfo } from "@alex/app/v1/server";
import { pluginFile } from "@earendil-works/chord/plugins";
import { clientFrame, MAX_AUDIO_FRAME, VOICE_PATH } from "./contract.ts";
import { HelperManager } from "./helper.ts";
import { VoiceSettings } from "./settings.ts";

const VoiceHelper = local("alex.voice-helper", {
  version: 1,
  params: {},
  members: {},
});
const input = compile(clientFrame);

export default defineFacet((host) => {
  host.serve(VoiceHelper, (_params, self) => {
    const info = self.get(ServerInfo, {});
    const settings = self.get(VoiceSettings, {});
    const helper = self.open(
      async () =>
        new HelperManager({
          home: info.home.value,
          command: settings.command.value,
          idleMs: settings.idleMs.value,
          nativeDir: pluginFile("native"),
        }),
      (manager) => manager.close(),
    );
    self.contribute(Http, {
      maxPayload: MAX_AUDIO_FRAME,
      sockets: {
        [VOICE_PATH]: (socket, _request, ctx) => {
          requireHttpOwner(ctx);
          let session: ReturnType<HelperManager["attach"]> | undefined;
          socket.on("close", () => session?.end());
          socket.on("message", (data, binary) => {
            if (socket.readyState !== socket.OPEN) return;
            const payload = Buffer.isBuffer(data)
              ? data
              : Array.isArray(data)
                ? Buffer.concat(data)
                : Buffer.from(data);
            const reject = () => socket.close(1008);
            if (binary) {
              if (
                !session ||
                payload.length > MAX_AUDIO_FRAME ||
                payload.length % 2
              )
                return reject();
              session.audio(payload);
              return;
            }
            let value: unknown;
            try {
              value = JSON.parse(payload.toString("utf8"));
            } catch {
              return reject();
            }
            if (!input.check(value)) return reject();
            if (value.type === "start") {
              if (session) return;
              session = helper.value.attach({
                send: (frame) => socket.send(JSON.stringify(frame)),
                audio: (pcm) => {
                  if (socket.bufferedAmount <= MAX_AUDIO_FRAME * 4)
                    socket.send(pcm);
                },
                close: () => socket.close(1000),
              });
            } else session?.input(value);
          });
        },
      },
    });
    return {};
  });
});
