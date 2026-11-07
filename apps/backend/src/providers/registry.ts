import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
export const PROVIDERS = [anthropicProvider(), openaiProvider()];
