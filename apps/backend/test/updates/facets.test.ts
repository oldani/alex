import assert from "node:assert/strict";
import test from "node:test";
import { readdir } from "node:fs/promises";
import { ctx } from "#support/chord.ts";
import { openPlugins, PLUGINS_DIRECTORY } from "#src/hosts/plugins.ts";

test("every plugin builds as a facet", { timeout: 60000 }, async (t) => {
  const plugins = openPlugins();
  t.after(() => plugins.close());
  // A plugin is named by its folder.
  const names = (await readdir(PLUGINS_DIRECTORY, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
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
