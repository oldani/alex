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
  compile,
  thinkingSchema,
} from "@alex/app/v1";
import { settingChange } from "./contract.ts";

// Persisted v1 definition: do not derive it from the current settingFields.
const changeV1 = union([
  obj({ key: lit("showThinking"), value: bool() }),
  obj({
    key: lit("defaultModel"),
    value: nullable(
      obj({ provider: str({ min: 1 }), modelId: str({ min: 1 }) }),
    ),
  }),
  obj({ key: lit("defaultThinking"), value: nullable(thinkingSchema) }),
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
]);
const RowsV1 = defineTable("settings", {
  version: 1,
  columns: { key: str(), value: json(changeV1, { version: 1 }) },
  key: ["key"],
});
const changes = compile(settingChange);
export const Rows = evolveTable(RowsV1, (table) =>
  table.json(
    "value",
    json(settingChange, {
      version: 2,
      migrate: (old, from) => {
        // Adding thinkingByModel changes no existing cell; missing settings use defaults.
        if (from !== 1 || !changes.check(old))
          throw new Error(`Cannot migrate settings value from version ${from}`);
        return old;
      },
    }),
  ),
);
