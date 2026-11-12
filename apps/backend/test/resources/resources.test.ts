import assert from "node:assert/strict";
import test from "node:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { defineFacet, constant } from "@alex/app/v1";
import { ProjectData } from "../../plugins/projects/contract.ts";
import { Resources } from "../../plugins/resources/contract.ts";
import { pluginFixture, clientOf, ctx } from "../support/chord.ts";
test("resources plugin lists current global resources and refuses a missing project", async (t) => {
  const unused = async () => {
    throw new Error("unused stub method");
  };
  const f = await pluginFixture("resources", {
    stubs: [
      {
        name: "@alex/projects",
        facet: defineFacet((host) =>
          host.serve(ProjectData, () => ({
            projects: constant([]),
            add: unused,
            rename: unused,
            remove: unused,
            touch: unused,
            git: unused,
            branches: unused,
            directories: unused,
            files: unused,
          })),
        ),
      },
    ],
  });
  t.after(() => f.cleanup());
  await writeFile(join(f.home, "AGENTS.md"), "Global instructions");
  const a = await clientOf(f.host);
  t.after(() => a.client.close(ctx));
  const ref = await a.client.get(Resources, {}, ctx);
  assert.ok(
    (await ref.list({}, ctx)).contextFiles.some(
      (r) => r.path === join(f.home, "AGENTS.md"),
    ),
  );
  await assert.rejects(
    ref.list({ projectId: "missing" }, ctx),
    /Project not found/,
  );
  assert.deepEqual(f.unserved(), []);
  assert.deepEqual(f.errors, []);
});
