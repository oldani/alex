import type { SqliteDatabase } from "@earendil-works/chord/sqlite";
import { ModelThinkingLevelSchema as thinkingSchema } from "@earendil-works/pi-ai/providers/model-schema";
import {
  compile,
  bool,
  int,
  num,
  oneOf,
  nullable,
  obj,
  str,
  type Schema,
  type Static,
} from "@earendil-works/pi-schema";
import type { Equals, UserSettings } from "@alex/protocol";
export { thinkingSchema };
export const modelSelectionSchema = nullable(
  obj({ provider: str({ minLength: 1 }), modelId: str({ minLength: 1 }) }),
);
true satisfies Equals<
  Static<typeof modelSelectionSchema>,
  UserSettings["defaultModel"]
>;
true satisfies Equals<
  Static<typeof thinkingSchema>,
  UserSettings["defaultThinking"]
>;
export const defaultModelSetting = defineSetting(
  "defaultModel",
  modelSelectionSchema,
  null,
);
export const defaultThinkingSetting = defineSetting(
  "defaultThinking",
  thinkingSchema,
  "medium",
);
export const retrySetting = defineSetting(
  "retry",
  obj({
    maxRetries: int({ minimum: 0 }),
    baseDelayMs: num({ minimum: 0 }),
    maxAgentDelayMs: num({ minimum: 0 }),
  }),
  { maxRetries: 3, baseDelayMs: 2000, maxAgentDelayMs: 60_000 },
);
export const toolExecutionSetting = defineSetting(
  "toolExecution",
  oneOf(["parallel", "sequential"]),
  "parallel",
);
export const queueModeSetting = {
  steering: defineSetting(
    "steeringMode",
    oneOf(["one-at-a-time", "all"]),
    "one-at-a-time",
  ),
  followUp: defineSetting(
    "followUpMode",
    oneOf(["one-at-a-time", "all"]),
    "one-at-a-time",
  ),
};
export const showThinkingSetting = defineSetting("showThinking", bool(), false);
export const userSettings = [
  showThinkingSetting,
  defaultModelSetting,
  defaultThinkingSetting,
  retrySetting,
  toolExecutionSetting,
  queueModeSetting.steering,
  queueModeSetting.followUp,
];

export function defineSetting<S extends Schema>(
  key: string,
  schema: S,
  defaultValue: Static<S>,
) {
  const validator = compile(schema);
  if (!validator.check(defaultValue))
    throw new Error(`Invalid default for setting ${key}`);
  return { key, defaultValue, check: validator.check };
}
type Setting<T> = {
  key: string;
  defaultValue: T;
  check: (value: unknown) => value is T;
};
export async function createSettingsStore(
  db: SqliteDatabase,
  definitions: readonly Setting<unknown>[] = [],
  warn: (message: string) => void = () => {},
) {
  const registry = new Map(definitions.map((s) => [s.key, s]));
  const cache = new Map<string, unknown>(
    definitions.map((s) => [s.key, structuredClone(s.defaultValue)]),
  );
  const listeners = new Set<(key: string) => void>();
  for (const row of await db.all<{ key: string; value: string }>(
    "SELECT key, value FROM settings",
  )) {
    const setting = registry.get(row.key);
    if (!setting) {
      warn(`Ignoring unknown setting: ${row.key}`);
      continue;
    }
    let value: unknown;
    try {
      value = JSON.parse(row.value);
    } catch {
      // Reported below as invalid.
    }
    // A bad stored value must not keep Alex from starting; the next set() replaces the row.
    if (!setting.check(value)) {
      warn(`Ignoring invalid stored setting, using its default: ${row.key}`);
      continue;
    }
    cache.set(row.key, value);
  }
  function assertRegistered(setting: Setting<unknown>) {
    if (registry.get(setting.key) !== setting)
      throw new Error(`Unregistered setting: ${setting.key}`);
  }
  return {
    get<T>(setting: Setting<T>): T {
      assertRegistered(setting);
      // Validated on load/set; never hand mutable cache objects to callers.
      return structuredClone(cache.get(setting.key)) as T;
    },
    async set<T>(setting: Setting<T>, input: unknown) {
      assertRegistered(setting);
      if (!setting.check(input))
        throw new Error(`Invalid setting: ${setting.key}`);
      const value = structuredClone(input);
      await db.run(
        "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
        setting.key,
        JSON.stringify(value),
        Date.now(),
      );
      cache.set(setting.key, value);
      for (const listener of listeners) listener(setting.key);
    },
    subscribe(listener: (key: string) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
