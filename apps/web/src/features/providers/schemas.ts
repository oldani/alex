import {
  arr,
  bool,
  compile,
  lit,
  nullable,
  num,
  obj,
  oneOf,
  opt,
  str,
  union,
  type Static,
} from "@earendil-works/pi-schema";
import type {
  Equals,
  LoginState,
  ProvidersSnapshot,
  ThinkingLevel,
  UserSettings,
} from "@alex/protocol";
/** pi-ai's levels, lowest first; the order drives clamping. */
export const THINKING_LEVELS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
true satisfies Equals<(typeof THINKING_LEVELS)[number], ThinkingLevel>;
export const thinkingSchema = oneOf(THINKING_LEVELS);
const provider = obj({
  id: str(),
  name: str(),
  methods: arr(
    obj({
      type: oneOf(["api_key", "oauth"]),
      name: str(),
      subscription: opt(bool()),
      loginLabel: opt(str()),
    }),
  ),
  active: opt(obj({ type: oneOf(["api_key", "oauth"]), source: str() })),
  stored: opt(oneOf(["api_key", "oauth"])),
  error: opt(obj({ code: oneOf(["oauth", "auth"]), message: str() })),
});
const model = obj({
  provider: str(),
  id: str(),
  name: str(),
  contextWindow: num(),
  maxTokens: opt(num()),
  reasoning: bool(),
  thinkingLevels: arr(thinkingSchema),
  input: arr(oneOf(["text", "image"])),
  cost: opt(
    obj({
      input: num(),
      output: num(),
      cacheRead: opt(num()),
      cacheWrite: opt(num()),
    }),
  ),
});
const settings = obj({
  showThinking: bool(),
  defaultModel: nullable(obj({ provider: str(), modelId: str() })),
  defaultThinking: thinkingSchema,
});
const link = obj({ url: str(), label: opt(str()) });
const event = union([
  obj({ type: lit("info"), message: str(), links: opt(arr(link)) }),
  obj({ type: lit("auth_url"), url: str(), instructions: opt(str()) }),
  obj({
    type: lit("device_code"),
    userCode: str(),
    verificationUri: str(),
    expiresInSeconds: opt(num()),
  }),
  obj({ type: lit("progress"), message: str() }),
]);
const prompt = union([
  obj({
    id: str(),
    type: oneOf(["text", "secret", "manual_code"]),
    message: str(),
    placeholder: opt(str()),
  }),
  obj({
    id: str(),
    type: lit("select"),
    message: str(),
    options: arr(obj({ id: str(), label: str(), description: opt(str()) })),
  }),
]);
const login = union([
  obj({ status: lit("running"), events: arr(event), prompt: opt(prompt) }),
  obj({ status: lit("done"), provider }),
  obj({ status: lit("failed"), message: str() }),
  obj({ status: lit("cancelled") }),
]);
const snapshot = obj({ providers: arr(provider), models: arr(model) });
true satisfies Equals<Static<typeof snapshot>, ProvidersSnapshot>;
true satisfies Equals<Static<typeof settings>, UserSettings>;
true satisfies Equals<Static<typeof login>, LoginState>;
export const snapshotValidator = compile(snapshot);
export const settingsValidator = compile(settings);
export const loginValidator = compile(login);
