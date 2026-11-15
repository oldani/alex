import {
  defineTable,
  evolveTable,
  json,
  str,
  bool,
  nullable,
  obj,
  oneOf,
  int,
  num,
  union,
  lit,
  arr,
  compile,
  thinkingSchema,
} from "@alex/app/v1";
import { settingChange } from "./contract.ts";

// Persisted v1–v3 definitions: do not derive them from the current settingFields.
const showThinkingV1 = obj({ key: lit("showThinking"), value: bool() });
const defaultModelV1 = obj({
  key: lit("defaultModel"),
  value: nullable(obj({ provider: str({ min: 1 }), modelId: str({ min: 1 }) })),
});
const defaultThinkingV1 = obj({
  key: lit("defaultThinking"),
  value: nullable(thinkingSchema),
});
const runPolicyV1 = [
  obj({
    key: lit("retry"),
    value: obj({
      maxRetries: int({ min: 0 }),
      baseDelayMs: num({ min: 0 }),
      maxAgentDelayMs: num({ min: 0 }),
    }),
  }),
  obj({ key: lit("toolExecution"), value: oneOf(["parallel", "sequential"]) }),
  obj({ key: lit("steeringMode"), value: oneOf(["one-at-a-time", "all"]) }),
  obj({ key: lit("followUpMode"), value: oneOf(["one-at-a-time", "all"]) }),
];
const changeV1 = union([
  showThinkingV1,
  defaultModelV1,
  defaultThinkingV1,
  ...runPolicyV1,
]);
const changeV2Variants = [
  showThinkingV1,
  defaultModelV1,
  defaultThinkingV1,
  obj({
    key: lit("thinkingByModel"),
    value: arr(
      obj({
        provider: str({ min: 1 }),
        modelId: str({ min: 1 }),
        thinking: thinkingSchema,
      }),
    ),
  }),
  ...runPolicyV1,
];
const changeV2 = union(changeV2Variants);
const changeV3 = union([
  ...changeV2Variants,
  obj({
    key: lit("compaction"),
    value: obj({
      enabled: bool(),
      reserveTokens: int({ min: 0 }),
      keepRecentTokens: int({ min: 0 }),
      backgroundTokens: int({ min: 0 }),
    }),
  }),
]);
const RowsV1 = defineTable("settings", {
  version: 1,
  columns: { key: str(), value: json(changeV1, { version: 1 }) },
  key: ["key"],
});
const changes = compile(settingChange);
const changesV2 = compile(changeV2);
const changesV3 = compile(changeV3);
const RowsV2 = evolveTable(RowsV1, (table) =>
  table.json(
    "value",
    json(changeV2, {
      version: 2,
      migrate: (old, from) => {
        // Adding thinkingByModel changes no existing cell; missing settings use defaults.
        if (from !== 1 || !changesV2.check(old))
          throw new Error(`Cannot migrate settings value from version ${from}`);
        return old;
      },
    }),
  ),
);
const RowsV3 = evolveTable(RowsV2, (table) =>
  table.json(
    "value",
    json(changeV3, {
      version: 3,
      migrate: (old, from) => {
        // Adding compaction changes no existing cell; missing settings use defaults.
        if ((from !== 1 && from !== 2) || !changesV3.check(old))
          throw new Error(`Cannot migrate settings value from version ${from}`);
        return old;
      },
    }),
  ),
);
export const Rows = evolveTable(RowsV3, (table) =>
  table.json(
    "value",
    json(settingChange, {
      version: 4,
      migrate: (old, from) => {
        // v4 keeps only compaction's on/off switch; the thresholds return to Durable's defaults.
        const value =
          from === 3 && changesV3.check(old) && old.key === "compaction"
            ? { key: "compaction", value: old.value.enabled }
            : old;
        if (from < 1 || from > 3 || !changes.check(value))
          throw new Error(`Cannot migrate settings value from version ${from}`);
        return value;
      },
    }),
  ),
);
