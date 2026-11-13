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
  thinkingSchema,
  type Static,
} from "@alex/app/v1";
export { THINKING_LEVELS, thinkingSchema } from "@alex/app/v1";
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
  /** The saved credential, the only way a provider connects. */
  stored: opt(oneOf(["api_key", "oauth"])),
  error: opt(obj({ code: oneOf(["oauth", "auth"]), message: str() })),
});
export const model = obj({
  provider: str(),
  providerName: str(),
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
const state = { statuses: arr(provider), models: arr(model), error: str() };
const methods = {
  setApiKey: method(obj({ provider: str(), key: str({ min: 1 }) })),
  logout: method(obj({ provider: str() })),
  startLogin: method(obj({ provider: str() }), obj({ id: str() })),
};
export const Providers = remote("alex.providers", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: { owner: { state, methods } },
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
  members: { ...state, ...methods },
});
