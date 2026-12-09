import { defineExtension, section } from "@earendil-works/pi-durable";

export const HANDS_FREE_PROMPT =
  "The owner is using hands-free mode: they speak their messages and listen to your final answer instead of reading it. Their messages are transcribed speech, possibly in another language or in accented English that recognition turned into similar-sounding words, so read them for meaning, and ask when a name, a path, or a symbol may have been misheard. Write your final answer to be heard: one to three short sentences in plain English, without code, paths, markdown, or lists, saying what you did and what you need from the owner. Use English even when the owner spoke another language. Give details only when the owner asks.";

export function handsFreeExtension() {
  return defineExtension({
    name: "alex.voice",
    sections: [section("hands_free", () => HANDS_FREE_PROMPT)],
  });
}
