/**
 * USD per million tokens (first-party API rates, cached Nov 2026; xAI rates Dec 2026, prompts
 * <200k tokens). Cache writes use the Anthropic 5-minute TTL multiplier (1.25x input); xAI reports
 * no cache writes and its responses carry their own cost, which src/xai.ts prefers. Update when prices change; unknown models cost 0 and log a warning.
 */
interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
}

const PRICES: Record<string, ModelPrice> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1 },
  "grok-4.7": { input: 2, output: 6, cacheRead: 0.5 },
  "grok-4.3": { input: 1.25, output: 2.5, cacheRead: 0.2 },
};

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
}

export function priceFor(model: string): ModelPrice | undefined {
  return PRICES[model] ?? PRICES[model.replace(/-(\d{8}|\d{4}|latest)$/, "")];
}

export function costUsd(model: string, u: TokenUsage): number {
  const p = priceFor(model);
  if (!p) return 0;
  const usd =
    (u.inputTokens * p.input +
      u.cacheCreationTokens * p.input * 1.25 +
      u.cacheReadTokens * p.cacheRead +
      u.outputTokens * p.output) /
    1_000_000;
  return Math.round(usd * 1e6) / 1e6;
}
