import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { openStore, sqliteBackend, type RowOf } from "@earendil-works/chord";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import { createHost, defineFacet, local, method, Server } from "@alex/app/v1";
import { Catalog } from "#plugins/conversations/contract.ts";
import { Rows } from "#plugins/conversations/storage.ts";
import { ctx } from "./chord.ts";

/** Seeds the real catalog table in a temporary home before opening the production server. */
export async function seedCatalog(
  home: string,
  items: readonly RowOf<NonNullable<(typeof Rows)["~columns"]>>[],
) {
  const dir = join(home, "server");
  await mkdir(dir, { recursive: true });
  const store = await openStore(
    sqliteBackend(await openNodeSqliteDatabase(join(dir, "store.sqlite"))),
    ctx,
  );
  const host = createHost({
    address: Server(),
    store,
    principal: { kind: "server" },
    onError: console.error,
  });
  try {
    // Chord addresses a table by its owning object name. This fixture serves only that table.
    const Seed = local(Catalog.name, {
      version: 1,
      params: {},
      members: { seed: method() },
    });
    await host.load(
      [
        {
          name: "test-catalog-seed",
          facet: defineFacet((facet) =>
            facet.serve(Seed, (_, self) => {
              const rows = self.table(Rows);
              return {
                seed: async (ctx) => {
                  await self.tx(async (tx) => {
                    for (const row of items) await tx.put(rows, row);
                  }, ctx);
                  return null;
                },
              };
            }),
          ),
        },
      ],
      ctx,
    );
    await (await host.get(Seed, {}, ctx)).seed(ctx);
  } finally {
    await host.close(ctx);
    await store.close(ctx);
  }
}
