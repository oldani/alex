import {
  defineFacet,
  query,
  compile,
  requireOwner,
  ownerMethods,
  grantBy,
  isOwner,
  notGranted,
} from "@alex/app/v1";
import {
  Settings,
  SETTINGS_OWNER,
  SettingsData,
  defaults,
  settingFields,
  type SettingsValues,
} from "./contract.ts";
import { Rows } from "./storage.ts";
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
  host.serve(
    Settings,
    (_, principal, _admitted, self) => {
      const data = self.get(SettingsData, {});
      if (principal.kind === "worker")
        return { values: data.values, set: notGranted };
      requireOwner(principal);
      return { values: data.values, ...ownerMethods(data, SETTINGS_OWNER) };
    },
    { admit: grantBy((p) => (isOwner(p) ? ["owner"] : [])) },
  );
});
