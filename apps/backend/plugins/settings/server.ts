import {
  defineFacet,
  defineTable,
  str,
  json,
  query,
  compile,
  forbidden,
  isOwner,
} from "@alex/app/v1";
import {
  Settings,
  SettingsData,
  settingChange,
  defaults,
  valuesSchema,
} from "./contract.ts";
const Rows = defineTable("settings", {
  version: 1,
  columns: { key: str(), value: json(settingChange, { version: 1 }) },
  key: ["key"],
});
const check = compile(valuesSchema);
export default defineFacet((host) => {
  host.serve(SettingsData, (_, self) => {
    const table = self.table(Rows);
    const rows = self.query(table, query(Rows), 100);
    return {
      values: self.derive([rows], ([rows]) => {
        const values = {
          ...defaults,
          ...Object.fromEntries(rows.map((row) => [row.key, row.value.value])),
        };
        if (!check.check(values)) throw new Error("Invalid stored settings");
        return values;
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
    if (!isOwner(principal)) throw forbidden("Owner required");
    const data = self.get(SettingsData, {});
    return {
      variant: "owner",
      members: {
        values: data.values,
        set: async (args, ctx) => {
          if (!ctx.principal || !isOwner(ctx.principal))
            throw forbidden("Owner required");
          return data.set(args, ctx);
        },
      },
    };
  });
});
