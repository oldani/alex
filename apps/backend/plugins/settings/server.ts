import {
  defineFacet,
  defineTable,
  str,
  json,
  query,
  compile,
  requireOwner,
  ownerMethods,
} from "@alex/app/v1";
import {
  Settings,
  SettingsData,
  settingChange,
  defaults,
  settingFields,
  type SettingsValues,
} from "./contract.ts";
const Rows = defineTable("settings", {
  version: 1,
  columns: { key: str(), value: json(settingChange, { version: 1 }) },
  key: ["key"],
});
const checks: Record<string, { check(value: unknown): boolean }> =
  Object.fromEntries(
    Object.entries(settingFields).map(([key, schema]) => [
      key,
      compile(schema),
    ]),
  );
export default defineFacet((host) => {
  host.serve(SettingsData, (_, self) => {
    const table = self.table(Rows);
    const rows = self.query(table, query(Rows), 100);
    return {
      // An invalid or unknown stored row falls back to its default instead of failing every setting.
      values: self.derive([rows], ([rows]) => {
        const values: Record<string, unknown> = { ...defaults };
        for (const { key, value } of rows)
          if (checks[key]?.check(value.value)) values[key] = value.value;
        return values as SettingsValues;
      }),
      set: async (change, ctx) => {
        await self.tx(
          (tx) => tx.put(table, { key: change.key, value: change }),
          ctx,
        );
        return null;
      },
    };
  });
  host.serve(Settings, (_, principal, self) => {
    const data = self.get(SettingsData, {});
    if (principal.kind === "worker")
      return { variant: "worker", members: { values: data.values } };
    requireOwner(principal);
    return {
      variant: "owner",
      members: { values: data.values, ...ownerMethods(data, ["set"]) },
    };
  });
});
