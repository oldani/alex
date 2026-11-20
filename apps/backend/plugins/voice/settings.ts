import { int, local, nullable, str } from "@alex/app/v1";

export const VoiceSettings = local("alex.voice-settings", {
  version: 1,
  params: {},
  members: { command: nullable(str()), idleMs: int() },
});

export const VOICE_IDLE_MS = 300_000;
