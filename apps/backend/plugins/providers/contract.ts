import {
  arr,
  bool,
  lit,
  num,
  obj,
  oneOf,
  opt,
  str,
  union,
  remote,
  local,
  method,
  serverHost,
  type Static,
} from "@alex/app/v1";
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

export const thinkingSchema = oneOf(THINKING_LEVELS);
export const provider = obj({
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
export const model = obj({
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
const link = obj({ url: str(), label: opt(str()) });
export const event = union([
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
export const prompt = union([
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
export const login = union([
  obj({ status: lit("running"), events: arr(event), prompt: opt(prompt) }),
  obj({ status: lit("done"), provider }),
  obj({ status: lit("failed"), message: str() }),
  obj({ status: lit("cancelled") }),
]);
export const snapshot = obj({ providers: arr(provider), models: arr(model) });
export type ProvidersSnapshot = Static<typeof snapshot>;

export type ProviderStatus = Static<typeof provider>;
export type ModelInfo = Static<typeof model>;
export type LoginState = Static<typeof login>;
export type LoginEvent = Static<typeof event>;
export type LoginPrompt = Static<typeof prompt>;
export const Providers = remote("alex.providers", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: {
      state: { statuses: arr(provider), models: arr(model), error: str() },
      methods: {
        setApiKey: method(obj({ provider: str(), key: str({ min: 1 }) })),
        logout: method(obj({ provider: str() })),
        startLogin: method(obj({ provider: str() }), obj({ id: str() })),
      },
    },
  },
});
export const Login = remote("alex.login", {
  version: 1,
  params: { id: str() },
  hostAddress: serverHost,
  variants: {
    owner: {
      state: { value: login },
      methods: {
        answer: method(obj({ step: str(), value: str() })),
        cancel: method(),
      },
    },
  },
});
export const ProviderData = local("alex.provider-data", {
  version: 1,
  params: {},
  members: {
    statuses: arr(provider),
    models: arr(model),
    error: str(),
    setApiKey: method(obj({ provider: str(), key: str({ min: 1 }) })),
    logout: method(obj({ provider: str() })),
    startLogin: method(obj({ provider: str() }), obj({ id: str() })),
  },
});
