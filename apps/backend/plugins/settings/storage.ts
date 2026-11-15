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

// Persisted v1 and v2 definitions: do not derive them from the current settingFields.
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
const changeV2 = union([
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
]);
const RowsV1 = defineTable("settings", {
  version: 1,
  columns: { key: str(), value: json(changeV1, { version: 1 }) },
  key: ["key"],
});
const changes = compile(settingChange);
const changesV2 = compile(changeV2);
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
export const Rows = evolveTable(RowsV2, (table) =>
  table.json(
    "value",
    json(settingChange, {
      version: 3,
      migrate: (old, from) => {
        // Adding compaction changes no existing cell; missing settings use defaults.
        if ((from !== 1 && from !== 2) || !changes.check(old))
          throw new Error(`Cannot migrate settings value from version ${from}`);
        return old;
      },
    }),
  ),
);
