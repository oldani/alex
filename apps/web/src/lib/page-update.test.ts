// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { pageBuild, shouldReload } from "./page-update";

describe("page updates", () => {
  it("names the page's build by its entry script", () => {
    document.head.innerHTML =
      '<script>window.theme = true</script><script type="module" crossorigin src="/assets/index-a.js"></script>';
    expect(pageBuild()).toBe("/assets/index-a.js");
  });

  it("reloads onto another build, once per build", () => {
    expect(shouldReload("/assets/index-a.js", "/assets/index-a.js", null)).toBe(
      false,
    );
    expect(shouldReload("/assets/index-a.js", "/assets/index-b.js", null)).toBe(
      true,
    );
    expect(
      shouldReload(
        "/assets/index-a.js",
        "/assets/index-b.js",
        "/assets/index-b.js",
      ),
    ).toBe(false);
    expect(shouldReload("/assets/index-a.js", null, null)).toBe(false);
    expect(shouldReload(null, "/assets/index-b.js", null)).toBe(false);
  });
});
