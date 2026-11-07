import type { SqliteDatabase } from "@earendil-works/chord/sqlite";
import { compile, type Schema, type Static } from "@earendil-works/pi-schema";

export function defineSetting<S extends Schema>(
  key: string,
  schema: S,
  defaultValue: Static<S>,
) {
  const validator = compile(schema);
  if (!validator.check(defaultValue))
    throw new Error("Invalid default for setting " + key);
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
      warn("Ignoring unknown setting: " + row.key);
      continue;
    }
    const value: unknown = JSON.parse(row.value);
    if (!setting.check(value))
      throw new Error("Invalid stored setting: " + row.key);
    cache.set(row.key, value);
  }
  return {
    get<T>(setting: Setting<T>): T {
      if (registry.get(setting.key) !== setting)
        throw new Error("Unregistered setting: " + setting.key);
      // Validated on load/set; never hand mutable cache objects to callers.
      return structuredClone(cache.get(setting.key)) as T;
    },
    async set<T>(setting: Setting<T>, input: unknown) {
      if (registry.get(setting.key) !== setting)
        throw new Error("Unregistered setting: " + setting.key);
      if (!setting.check(input))
        throw new Error("Invalid setting: " + setting.key);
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
