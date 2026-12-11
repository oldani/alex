import type { ConversationId } from "@alex/app/v1";
import { createRoot, createSignal, flush } from "solid-js";
import { expect, it, vi } from "vitest";
import { createHandsFree, type VoicePlace } from "./hands-free";
import { HandsFreeSession } from "./session";

const place = (key: string, conversation?: ConversationId): VoicePlace => ({
  key,
  conversation,
  working: () => false,
  answer: () => undefined,
  failed: () => false,
  disabledReason: () => "",
  send: () => {},
  stop: () => {},
});

it("keeps the session the draft started for the conversation it starts, holds the prompt there, and stops on navigation", () => {
  const startMic = vi.fn();
  const closeMic = vi.fn();
  class Session extends HandsFreeSession {
    override async start() {
      startMic();
    }
    override dispose() {
      closeMic();
      super.dispose();
    }
  }
  /** The conversation the page holds `Voice` for. */
  let held: () => string | undefined = () => undefined;
  const { voice, setWhere, setStarting, dispose } = createRoot((dispose) => {
    const [where, setWhere] = createSignal<VoicePlace | undefined>(
      place("draft"),
    );
    const [starting, setStarting] = createSignal<string>();
    const voice = createHandsFree({
      place: where,
      starting: (key) => starting() === key,
      usePrompt: (conversation) => {
        held = conversation;
        return () => true;
      },
      newSession: (...args) => new Session(...args),
    });
    return { voice, setWhere, setStarting, dispose };
  });
  voice.toggle();
  flush();
  expect(voice.on()).toBe(true);
  expect(startMic).toHaveBeenCalledOnce();
  expect(held()).toBeUndefined();

  // Send: the draft takes a new ID before the page opens the conversation it starts.
  setStarting("draft");
  setWhere(place("next-draft"));
  flush();
  setWhere(place("draft"));
  flush();
  setStarting(undefined);
  setWhere(place("draft", "draft" as ConversationId));
  flush();
  expect(voice.on()).toBe(true);
  expect(closeMic).not.toHaveBeenCalled();
  expect(held()).toBe("draft");

  setWhere(place("another", "another" as ConversationId));
  flush();
  expect(voice.on()).toBe(false);
  expect(closeMic).toHaveBeenCalledOnce();
  expect(held()).toBeUndefined();
  dispose();
});
