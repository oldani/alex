import { createRoot, flush } from "solid-js";
import { afterEach, expect, it } from "vitest";
import { createTextSize, textSizeScript } from "./text-size";

const scale = () =>
  document.documentElement.style.getPropertyValue("--text-scale");

afterEach(() => {
  localStorage.clear();
  document.documentElement.style.removeProperty("--text-scale");
});

it("keeps this device's text size, and the first script applies it as the page does", () => {
  localStorage.setItem("alex.text-size", "constructor");
  new Function(textSizeScript)();
  expect(scale()).toBe("1");

  const [textSize, dispose] = createRoot((dispose) => [
    createTextSize(),
    dispose,
  ]);
  expect(textSize.size()).toBe("default");
  textSize.set("larger");
  flush();
  expect(textSize.size()).toBe("larger");
  expect(scale()).toBe("1.3");
  dispose();

  document.documentElement.style.removeProperty("--text-scale");
  new Function(textSizeScript)();
  expect(scale()).toBe("1.3");
});
