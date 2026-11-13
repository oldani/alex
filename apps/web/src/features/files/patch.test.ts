import { expect, it } from "vitest";
import { patchCounts } from "./patch";
it("counts pi edit hunk lines, not file headers or unchanged context", () => {
  expect(
    patchCounts(
      "--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,3 @@\n context\n-old\n+new\n+another\n",
    ),
  ).toEqual({ additions: 2, deletions: 1 });
});
