import { screen, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { present } from "@/test/present";
import { renderApp } from "@/test/render-app";

const observers: {
  callback: IntersectionObserverCallback;
  target?: Element;
}[] = [];
vi.stubGlobal(
  "IntersectionObserver",
  class {
    entry: (typeof observers)[number];
    constructor(callback: IntersectionObserverCallback) {
      this.entry = { callback };
      observers.push(this.entry);
    }
    observe(target: Element) {
      this.entry.target = target;
    }
    disconnect() {}
    unobserve() {}
  },
);
afterEach(() => {
  observers.length = 0;
});

const sidebar = () =>
  screen.getByRole("complementary", { name: "Conversations" });
const section = (name: string) => {
  const label = within(sidebar()).getByText(name);
  return present(
    label.closest<HTMLElement>("section") ??
      label.closest<HTMLElement>("[data-slot=collapsible]"),
    `${name} section`,
  );
};

describe("the sidebar", () => {
  test("sorts rows into Needs you, Working and Settled, and follows status changes", async () => {
    const { fx } = renderApp();
    await screen.findByText("Set up and run Sofi for TestFlight");
    expect(
      within(section("Needs you")).getByText(
        "Set up and run Sofi for TestFlight",
      ),
    ).toBeInTheDocument();
    expect(
      within(section("Working")).getByText("Split resources panel into tabs"),
    ).toBeInTheDocument();
    expect(
      within(section("Settled")).queryByText("Fix composer focus after send"),
    ).not.toBeInTheDocument();

    const sofi = present(
      fx.state.rows.find((r) => r.title.startsWith("Set up")),
      "TestFlight row",
    );
    fx.update((s) => {
      s.statuses[sofi.id] = { running: true, working: true };
    });
    flush();
    expect(
      within(section("Working")).getByText(
        "Set up and run Sofi for TestFlight",
      ),
    ).toBeInTheDocument();
    expect(
      within(section("Needs you")).queryByText(
        "Set up and run Sofi for TestFlight",
      ),
    ).not.toBeInTheDocument();
  });

  test("Settled loads older pages when its end scrolls into view", async () => {
    const { fx } = renderApp();
    const settled = await screen.findByRole("button", { name: /Settled/ });
    settled.click();
    flush();
    await within(sidebar()).findByText("Fix composer focus after send");
    const sentinel = present(observers.at(-1), "sentinel observer");
    sentinel.callback(
      [
        {
          isIntersecting: true,
          target: present(sentinel.target, "sentinel"),
        } as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    );
    await within(sidebar()).findByText("Reset search index on schema bump");
    expect(fx.calls("conversations.loadOlder")).toHaveLength(1);
  });
});
