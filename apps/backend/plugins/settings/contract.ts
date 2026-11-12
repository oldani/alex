import {
  remote,
  local,
  method,
  obj,
  str,
  bool,
  nullable,
  oneOf,
  int,
  num,
  union,
  lit,
  serverHost,
  type Static,
} from "@alex/app/v1";
export const thinkingSchema = oneOf([
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);
const retrySchema = obj({
  maxRetries: int({ min: 0 }),
  baseDelayMs: num({ min: 0 }),
  maxAgentDelayMs: num({ min: 0 }),
});
export const valuesSchema = obj({
  showThinking: bool(),
  defaultModel: nullable(
    obj({ provider: str({ min: 1 }), modelId: str({ min: 1 }) }),
  ),
  defaultThinking: thinkingSchema,
  retry: retrySchema,
  toolExecution: oneOf(["parallel", "sequential"]),
  steeringMode: oneOf(["one-at-a-time", "all"]),
  followUpMode: oneOf(["one-at-a-time", "all"]),
});
export type SettingsValues = Static<typeof valuesSchema>;
export type UserSettings = Pick<
  SettingsValues,
  "showThinking" | "defaultModel" | "defaultThinking"
>;
export type ModelSelection = NonNullable<SettingsValues["defaultModel"]>;
export type ThinkingLevel = Static<typeof thinkingSchema>;
export const defaults: SettingsValues = {
  showThinking: false,
  defaultModel: null,
  defaultThinking: "medium",
  retry: { maxRetries: 3, baseDelayMs: 2000, maxAgentDelayMs: 60000 },
  toolExecution: "parallel",
  steeringMode: "one-at-a-time",
  followUpMode: "one-at-a-time",
};
export const settingChange = union([
  obj({ key: lit("showThinking"), value: bool() }),
  obj({
    key: lit("defaultModel"),
    value: nullable(
      obj({ provider: str({ min: 1 }), modelId: str({ min: 1 }) }),
    ),
  }),
  obj({ key: lit("defaultThinking"), value: thinkingSchema }),
  obj({ key: lit("retry"), value: retrySchema }),
  obj({ key: lit("toolExecution"), value: oneOf(["parallel", "sequential"]) }),
  obj({ key: lit("steeringMode"), value: oneOf(["one-at-a-time", "all"]) }),
  obj({ key: lit("followUpMode"), value: oneOf(["one-at-a-time", "all"]) }),
]);
export const SettingsData = local("alex.settings-data", {
  version: 1,
  params: {},
  members: { values: valuesSchema, set: method(settingChange) },
});
export const Settings = remote("alex.settings", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: {
      state: { values: valuesSchema },
      methods: { set: method(settingChange) },
    },
  },
});
