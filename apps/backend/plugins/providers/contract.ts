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
  nullable,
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
const modelFields = {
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
};
/** A model as the provider's catalog lists it. */
export const catalogModel = obj(modelFields);
export const model = obj({
  ...modelFields,
  /** Whether the model picker lists it: the provider shows every model, or lists this one. */
  enabled: bool(),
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
export const snapshot = obj({
  providers: arr(provider),
  models: arr(catalogModel),
});
export type ProvidersSnapshot = Static<typeof snapshot>;

export type ProviderStatus = Static<typeof provider>;
export type CatalogModel = Static<typeof catalogModel>;
export type ModelInfo = Static<typeof model>;
export type LoginState = Static<typeof login>;
export type LoginEvent = Static<typeof event>;
export type LoginPrompt = Static<typeof prompt>;
const usageWindow = obj({
  kind: oneOf(["five_hour", "weekly"]),
  percentLeft: num({ min: 0, max: 100 }),
  /** Unix time in milliseconds. */
  resetsAt: opt(num()),
});
const usage = union([
  obj({ status: lit("unsupported") }),
  obj({ status: lit("unavailable") }),
  obj({ status: lit("available"), windows: arr(usageWindow) }),
]);
export type UsageWindow = Static<typeof usageWindow>;
export type ProviderUsage = Static<typeof usage>;
const state = { statuses: arr(provider), models: arr(model), error: str() };
const methods = {
  setApiKey: method(obj({ provider: str(), key: str({ min: 1 }) })),
  logout: method(obj({ provider: str() })),
  startLogin: method(obj({ provider: str() }), obj({ id: str() })),
  /** `null` enables every model, including ones the provider adds later. */
  setEnabledModels: method(
    obj({ provider: str(), modelIds: nullable(arr(str())) }),
  ),
  /** Fetches every connected provider's catalog now; answers the names of providers that failed. */
  refreshModels: method(undefined, obj({ failed: arr(str()) })),
  /** The connected account's usage windows; the integrations report them for the whole account. */
  usage: method(obj({ provider: str() }), usage),
};
export const Providers = remote("alex.providers", {
  // 5: a new base (ticks replaced variants; older versions are refused, their pages reload).
  // 6: `usage` takes a provider instead of a model.
  version: 6,
  params: {},
  hostAddress: serverHost,
  state,
  methods,
});
export const Login = remote("alex.login", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: { id: str() },
  hostAddress: serverHost,
  state: { value: login },
  methods: {
    answer: method(obj({ step: str(), value: str() })),
    cancel: method(),
  },
});
export const ProviderData = local("alex.provider-data", {
  version: 5,
  params: {},
  members: { ...state, ...methods },
});
