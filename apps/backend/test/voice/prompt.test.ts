import assert from "node:assert/strict";
import test from "node:test";
import { until } from "@alex/app/v1";
import { Voice } from "#plugins/voice/contract.ts";
import { clientOf, ctx } from "#support/chord.ts";
import { workerFixture } from "#support/workers.ts";

test("hands-free instructions follow the last owner's hold in the conversation", {
  timeout: 30_000,
}, async (t) => {
  // pi-ai supplies the prompt as system messages with named section updates.
  const response = `(context) => {
    let prompt;
    for (const m of context.messages) {
      if (m.role === "system" && m.sections && "hands_free" in m.sections)
        prompt = m.sections.hands_free;
    }
    return fauxAssistantMessage(prompt?.includes("hands-free mode") ? "on" : "off");
  }`;
  const f = await workerFixture({
    responses: `[${response}, fauxAssistantMessage("A title"), ${response}, ${response}, ${response}]`,
  });
  t.after(() => f.close());
  const { chat, conversationId, transcript } = await f.create();
  const other = await clientOf(f.server.host, "other-device");
  t.after(() => other.client.close(ctx));

  async function answers(count: number) {
    return (
      await until(
        transcript.view,
        (view) =>
          texts(view.entries).length >= count && !view.docs["pi.live"]?.running,
        ctx,
      )
    ).entries;
  }
  function texts(entries: typeof transcript.view.value.entries) {
    return entries.flatMap((entry) =>
      (entry.model ?? []).flatMap((message) =>
        message.role === "assistant"
          ? message.content.flatMap((part) =>
              part.type === "text" ? [part.text] : [],
            )
          : [],
      ),
    );
  }
  const send = (n: number) =>
    chat.send({ content: `Message ${n}`, requestId: `message-${n}` }, ctx);

  assert.deepEqual(texts(await answers(1)), ["off"]);
  const a = f.client.hold(Voice, { conversation: conversationId }, ctx);
  const b = other.client.hold(Voice, { conversation: conversationId }, ctx);
  await Promise.all(
    [a, b].map((ref) => until(ref.state, (s) => s.kind === "live", ctx)),
  );
  await send(2);
  assert.deepEqual(texts(await answers(2)), ["off", "on"]);
  b.release();
  await send(3);
  assert.deepEqual(texts(await answers(3)), ["off", "on", "on"]);
  a.release();
  await send(4);
  assert.deepEqual(texts(await answers(4)), ["off", "on", "on", "off"]);
});
