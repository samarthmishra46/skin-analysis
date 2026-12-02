import Anthropic from "@anthropic-ai/sdk";
import type { AiConfig } from "./config";

let cached: { key: string; client: Anthropic } | undefined;

/** Server-side client. The key comes from env and never leaves the server. */
export function getAnthropicClient(config: AiConfig): Anthropic {
  if (!config.apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
  if (cached?.key !== config.apiKey) {
    cached = {
      key: config.apiKey,
      client: new Anthropic({ apiKey: config.apiKey, maxRetries: 2, timeout: 90_000 }),
    };
  }
  return cached.client;
}
