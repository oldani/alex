import type { ModelInfo } from "@plugins/providers/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import { render, screen, waitFor } from "@solidjs/testing-library";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ModelChoice } from "@/state/model-choice";
import { ModelPicker } from "./model-picker";

const model = (id: string): ModelInfo => ({
  provider: "faux",
  providerName: "Faux",
  id,
  name: id,
  contextWindow: 1000,
  reasoning: true,
  thinkingLevels: ["off", "low", "high"],
  input: ["text"],
  enabled: true,
});

describe("ModelPicker", () => {
  it("chooses a model and level from the keyboard, then returns focus to the message box", async () => {
    const user = userEvent.setup();
    const models = [model("one"), model("two")];
    const chosen: [ModelSelection, ThinkingLevel | undefined][] = [];
    const choice: ModelChoice = {
      models: () => models,
      model: () => models[0],
      thinking: () => "off",
      levelFor: () => "off",
      choose: (selection, level) => chosen.push([selection, level]),
    };
    const box = document.createElement("textarea");
    document.body.append(box);
    render(() => <ModelPicker models={choice} returnFocus={() => box} />);
    await user.click(screen.getByRole("button", { name: /Model: one/ }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("option", { name: /one/ }),
      ),
    );
    await user.keyboard("{ArrowDown}{ArrowRight}{ArrowRight}{Enter}");
    expect(chosen).toEqual([[{ provider: "faux", modelId: "two" }, "high"]]);
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(box.value).toBe("");
    box.remove();
  });
});
