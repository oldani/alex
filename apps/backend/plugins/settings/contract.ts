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
  /** Whether Durable compacts automatically; its thresholds keep their defaults. */
  compaction: bool(),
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
  compaction: true,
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
  version: 4,
  params: {},
  members: { values: valuesSchema, set: method(settingChange) },
});
/** What the `owner` tick gives `Settings`. */
export const SETTINGS_OWNER = ["set"] as const;
export const Settings = remote("alex.settings", {
  // 5: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 5,
  params: {},
  hostAddress: serverHost,
  /** `values` has no tick: owners and workers both get it. */
  state: { values: valuesSchema },
  methods: { set: method(settingChange) },
  ticks: { owner: { gives: SETTINGS_OWNER } },
});
