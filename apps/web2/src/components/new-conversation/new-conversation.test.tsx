import { PluginError } from "@earendil-works/chord";
import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import { fireEvent, screen, waitFor } from "@solidjs/testing-library";
import { settle } from "@ui-sdk/core/testing";
import { createAgent } from "@ui-sdk/solid/agent";
import userEvent from "@testing-library/user-event";
import { flush } from "solid-js";
import { describe, expect, test } from "vitest";
import { present } from "@/test/present";
import { renderApp } from "@/test/render-app";

const agent = createAgent();
const message = () => screen.getByLabelText<HTMLTextAreaElement>("Message");
const sendButton = () => screen.getByRole("button", { name: "Send" });

describe("the new-conversation screen", () => {
  test("an agent finds every control, writes a message and sends it", async () => {
    const { artifact } = await captureArtifact(
      async () => {
        const { fx } = renderApp();
        await screen.findByRole("button", { name: /^Model: Claude Opus 5.5/ });
        await settle();
        const components = agent
          .snapshot()
          .filter((entry) => !entry.offPage && entry.component !== "more");
        for (const entry of components)
          expect(
            entry.label,
            `${entry.component} ${entry.ref} has no name`,
          ).toBeTruthy();
        const labels = components.map((entry) => entry.label);
        for (const label of [
          "Message",
          "Send",
          "Model: Claude Opus 5.5 high",
          "Project: alex. Change project",
          "Current checkout",
          "Branch: main",
          "Toggle sidebar",
          "Files",
          "Changes",
          "Settings",
          "Add project",
        ])
          expect(labels, `${label} is missing`).toContainEqual(
            expect.stringContaining(label),
          );

        // "Commit message" in the side panel holds the word too: name the composer's box by its ref.
        const box = present(
          components.find((entry) => entry.label === "Message"),
          "Message box",
        );
        const result = await agent.act({
          steps: [
            { ref: box.ref, action: "setValue", args: ["Add a dark theme"] },
            { ref: "Send", action: "press" },
          ],
        });
        expect(result.ok, result.error?.message).toBe(true);
        await waitFor(() => expect(fx.calls("starts.create")).toHaveLength(1));
        const [input] = fx.calls("starts.create")[0] as [
          Record<string, unknown>,
        ];
        expect(input).toMatchObject({
          projectId: "alex",
          model: { provider: "anthropic", modelId: "claude-opus-5.5" },
          thinking: "high",
          content: "Add a dark theme",
        });
        expect(input.id).toMatch(/^[0-9a-f-]{36}$/);
        await screen.findByText("Started in alex · main");
        expect(message().value).toBe("");
      },
      { scenario: "new-conversation-agent" },
    );
    expectNoDiagnostics(artifact);
  });

  test("Enter sends, and Shift+Enter starts a new line", async () => {
    const { fx } = renderApp();
    const user = userEvent.setup();
    await screen.findByRole("button", { name: /^Model: Claude Opus 5.5/ });
    await user.click(message());
    await user.keyboard("First line{Shift>}{Enter}{/Shift}second line");
    expect(message().value).toBe("First line\nsecond line");
    expect(fx.calls("starts.create")).toHaveLength(0);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(fx.calls("starts.create")).toHaveLength(1));
    expect(fx.calls("starts.create")[0]?.[0]).toMatchObject({
      content: "First line\nsecond line",
    });
  });

  test("without a provider, Send is disabled and says why", async () => {
    renderApp({
      fixtures: (f) => {
        f.models = [];
      },
    });
    await screen.findAllByText("Connect a provider to start.");
    fireEvent.input(message(), { target: { value: "Hello" } });
    flush();
    expect(sendButton()).toHaveAttribute("aria-disabled", "true");
  });

  test("a refused start puts the text back, before anything typed since, with the server's message", async () => {
    const { fx } = renderApp();
    let refuse!: () => void;
    fx.answer(
      "starts.create",
      () =>
        new Promise((_, reject) => {
          refuse = () =>
            reject(
              new PluginError("project_missing", "The project folder is gone."),
            );
        }),
    );
    const user = userEvent.setup();
    await screen.findByRole("button", { name: /^Model: Claude Opus 5.5/ });
    await user.click(message());
    await user.keyboard("Fix the build{Enter}");
    await waitFor(() => expect(fx.calls("starts.create")).toHaveLength(1));
    expect(message().value).toBe("");
    await user.keyboard("And the tests");
    refuse();
    expect(
      await screen.findByText("The project folder is gone."),
    ).toBeInTheDocument();
    expect(message().value).toBe("Fix the build\n\nAnd the tests");
  });

  test("a lost answer is asked again with the same IDs once the connection is back", async () => {
    const { fx } = renderApp();
    let lose = true;
    fx.answer("starts.create", async (input: { id: string }) => {
      // The socket drops on its own, outside the start's transaction.
      await Promise.resolve();
      if (lose) {
        lose = false;
        fx.update((s) => {
          s.connection = { kind: "reconnecting", retryAt: Date.now() + 250 };
        });
        throw new Error("Connection lost");
      }
      return { conversationId: input.id };
    });
    const user = userEvent.setup();
    await screen.findByRole("button", { name: /^Model: Claude Opus 5.5/ });
    await user.click(message());
    await user.keyboard("Ship it{Enter}");
    await waitFor(() => expect(fx.calls("starts.create")).toHaveLength(1));
    await screen.findByText("Reconnecting…");
    expect(fx.calls("starts.create")).toHaveLength(1);

    fx.update((s) => {
      s.connection = { kind: "connected" };
    });
    await screen.findByText("Started in alex · main");
    const [first, second] = fx.calls("starts.create") as [
      [{ id: string; requestId: string }],
      [{ id: string; requestId: string }],
    ];
    expect(second[0].id).toBe(first[0].id);
    expect(second[0].requestId).toBe(first[0].requestId);
  });

  test("a start that gets no answer comes back, and sending it again reuses its IDs", async () => {
    const { fx } = renderApp();
    fx.answer("starts.create", () => {
      throw new Error("Connection lost");
    });
    const user = userEvent.setup();
    await screen.findByRole("button", { name: /^Model: Claude Opus 5.5/ });
    await user.click(message());
    await user.keyboard("Ship it{Enter}");
    expect(
      await screen.findByText("Alex didn't answer. Send again to retry."),
    ).toBeInTheDocument();
    expect(message().value).toBe("Ship it");

    fx.answer("starts.create", undefined);
    await user.keyboard("{Enter}");
    await screen.findByText("Started in alex · main");
    const calls = fx.calls("starts.create") as [
      { id: string; requestId: string },
    ][];
    const first = calls[0]?.[0];
    const last = calls.at(-1)?.[0];
    expect(last?.id).toBe(first?.id);
    expect(last?.requestId).toBe(first?.requestId);
  });
});
