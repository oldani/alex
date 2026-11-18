import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { ctx } from "#support/chord.ts";
import { openPlugins, PLUGINS_DIRECTORY } from "#src/hosts/plugins.ts";

test("every plugin builds as a facet", { timeout: 60000 }, async (t) => {
  const plugins = openPlugins();
  t.after(() => plugins.close());
  const names: string[] = [];
  for (const entry of await readdir(PLUGINS_DIRECTORY, { withFileTypes: true }))
    if (entry.isDirectory()) {
      const manifest = JSON.parse(
        await readFile(
          join(PLUGINS_DIRECTORY, entry.name, "package.json"),
          "utf8",
        ),
      ) as { name: string };
      names.push(manifest.name);
    }
  const built = await plugins.build(names, ctx);
  const failed = built.facets.flatMap((facet) =>
    facet.kind === "failed"
      ? [`${facet.plugin}: ${facet.errors.join("; ")}`]
      : [],
  );
  assert.deepEqual(failed, []);
  assert.deepEqual(
    [...new Set(built.facets.map((facet) => facet.plugin))].sort(),
    names.sort(),
  );
});
