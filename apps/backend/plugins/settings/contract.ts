import {
  remote,
  local,
  arr,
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
  thinkingSchema,
  type Schema,
  type Static,
} from "@alex/app/v1";
export { thinkingSchema };
const queueMode = oneOf(["one-at-a-time", "all"]);
/** Every setting's schema by key: the values, each change, and per-key validation derive from it. */
export const settingFields = {
  showThinking: bool(),
  defaultModel: nullable(
    obj({ provider: str({ min: 1 }), modelId: str({ min: 1 }) }),
  ),
  defaultThinking: nullable(thinkingSchema),
  /** The level each model was last used with, so changing one model's thinking leaves the others. */
  thinkingByModel: arr(
    obj({
      provider: str({ min: 1 }),
      modelId: str({ min: 1 }),
      thinking: thinkingSchema,
    }),
  ),
  retry: obj({
    maxRetries: int({ min: 0 }),
    baseDelayMs: num({ min: 0 }),
    maxAgentDelayMs: num({ min: 0 }),
  }),
  toolExecution: oneOf(["parallel", "sequential"]),
  steeringMode: queueMode,
  followUpMode: queueMode,
  /** Durable's automatic compaction policy; manual compaction ignores `enabled`. */
  compaction: obj({
    enabled: bool(),
    reserveTokens: int({ min: 0 }),
    keepRecentTokens: int({ min: 0 }),
    backgroundTokens: int({ min: 0 }),
  }),
};
type Fields = typeof settingFields;
export const valuesSchema = obj(settingFields);
export type SettingsValues = Static<typeof valuesSchema>;
export type UserSettings = Pick<
  SettingsValues,
  | "showThinking"
  | "defaultModel"
  | "defaultThinking"
  | "thinkingByModel"
  | "toolExecution"
  | "steeringMode"
  | "followUpMode"
  | "compaction"
>;
export type ModelSelection = NonNullable<SettingsValues["defaultModel"]>;
export type ThinkingLevel = Static<typeof thinkingSchema>;
export const defaults: SettingsValues = {
  showThinking: false,
  defaultModel: null,
  defaultThinking: null,
  thinkingByModel: [],
  retry: { maxRetries: 3, baseDelayMs: 2000, maxAgentDelayMs: 60000 },
  toolExecution: "parallel",
  steeringMode: "one-at-a-time",
  followUpMode: "one-at-a-time",
  // Durable's built-in compaction defaults.
  compaction: {
    enabled: true,
    reserveTokens: 16384,
    keepRecentTokens: 20000,
    backgroundTokens: 32768,
  },
};
export type SettingChange = {
  [K in keyof Fields]: { key: K; value: Static<Fields[K]> };
}[keyof Fields];
// The union's static type is lost in `Object.entries`; `Change` restores it from the same fields.
export const settingChange = union(
  Object.entries(settingFields).map(([key, value]) =>
    obj({ key: lit(key), value }),
  ),
) as Schema<unknown> as Schema<SettingChange>;
export const SettingsData = local("alex.settings-data", {
  version: 3,
  params: {},
  members: { values: valuesSchema, set: method(settingChange) },
});
export const Settings = remote("alex.settings", {
  version: 3,
  params: {},
  hostAddress: serverHost,
  variants: {
    worker: { state: { values: valuesSchema } },
    owner: {
      state: { values: valuesSchema },
      methods: { set: method(settingChange) },
    },
  },
});
