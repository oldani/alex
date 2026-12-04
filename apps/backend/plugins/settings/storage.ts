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
  unknown,
} from "@alex/app/v1";

// Persisted v1–v4 definitions: do not derive them from the current settingFields.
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
// v4 is the settingFields of its day, in their order: the same schema, so the same fingerprint.
const changeV4 = union([
  ...changeV2Variants,
  obj({ key: lit("compaction"), value: bool() }),
]);
const RowsV1 = defineTable("settings", {
  version: 1,
  columns: { key: str(), value: json(changeV1, { version: 1 }) },
  key: ["key"],
});
const changesV1 = compile(changeV1);
const changesV2 = compile(changeV2);
const changesV3 = compile(changeV3);
const changesV4 = compile(changeV4);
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
const RowsV4 = evolveTable(RowsV3, (table) =>
  table.json(
    "value",
    json(changeV4, {
      version: 4,
      migrate: (old, from) => {
        // v4 keeps only compaction's on/off switch; the thresholds return to Durable's defaults.
        const value =
          from === 3 && changesV3.check(old) && old.key === "compaction"
            ? { key: "compaction", value: old.value.enabled }
            : old;
        if (from < 1 || from > 3 || !changesV4.check(value))
          throw new Error(`Cannot migrate settings value from version ${from}`);
        return value;
      },
    }),
  ),
);
// v5 stops versioning the column for each new setting: the server checks every value against `settingFields` on
// read and falls back to the default, and `set` checks it at the contract boundary. No cell changes shape.
export const Rows = evolveTable(RowsV4, (table) =>
  table.json(
    "value",
    json(obj({ key: str(), value: unknown() }), {
      version: 5,
      // Chord calls this once with the cell's stored version.
      migrate: (old, from) => {
        if (from === 4 && changesV4.check(old)) return old;
        // As v4 did: v4 keeps only compaction's on/off switch.
        if (from === 3 && changesV3.check(old))
          return old.key === "compaction"
            ? { key: "compaction", value: old.value.enabled }
            : old;
        if (from === 2 && changesV2.check(old)) return old;
        if (from === 1 && changesV1.check(old)) return old;
        return invalidCell(from);
      },
    }),
  ),
);
function invalidCell(from: number): never {
  throw new Error(`Cannot migrate settings value from version ${from}`);
}
