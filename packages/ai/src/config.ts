/**
 * Server-only AI configuration. Never import from client components: it reads the API key.
 */

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

const EFFORTS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];

function effortFromEnv(value: string | undefined, fallback: Effort): Effort {
  return EFFORTS.includes(value as Effort) ? (value as Effort) : fallback;
}

/** Which LLM API serves analysis, enrichment and ranking (`LLM_PROVIDER`). */
export type LlmProvider = "anthropic" | "xai";

export function providerFromEnv(value: string | undefined): LlmProvider {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "xai" || v === "grok") return "xai";
  if (v === "" || v === "anthropic" || v === "claude") return "anthropic";
  throw new Error(`Unknown LLM_PROVIDER "${value}" (use "claude" or "xai")`);
}

export interface AiConfig {
  provider: LlmProvider;
  /** Key of the active provider (ANTHROPIC_API_KEY or XAI_API_KEY). */
  apiKey: string | undefined;
  /** Vision analysis + recommendation ranking. */
  model: string;
  /** Cheaper model for catalog enrichment. */
  enrichModel: string;
  analysisEffort: Effort;
  enrichEffort: Effort;
  /** Findings below this confidence are dropped. */
  minConfidence: number;
  /** True when there is no usable key (or AI_MOCK=1): the pipeline returns mock results. */
  mock: boolean;
}

/** Placeholder keys from .env.example / dummy values never reach the API. */
export function isPlaceholderKey(key: string | undefined): boolean {
  if (!key) return true;
  return /dummy|replace|\.\.\.|^sk-ant-$|^xai-$|placeholder|changeme/i.test(key) || key.length < 20;
}

export function getAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const provider = providerFromEnv(env.LLM_PROVIDER);
  const xai = provider === "xai";
  const apiKey = xai ? env.XAI_API_KEY : env.ANTHROPIC_API_KEY;
  return {
    provider,
    apiKey,
    model: xai ? env.XAI_MODEL || "grok-4.7" : env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
    enrichModel: xai
      ? env.XAI_ENRICH_MODEL || "grok-4.3"
      : env.ANTHROPIC_ENRICH_MODEL || "claude-haiku-5-5",
    analysisEffort: effortFromEnv(env.ANALYSIS_EFFORT, "medium"),
    enrichEffort: effortFromEnv(env.ENRICH_EFFORT, "low"),
    minConfidence: Number(env.ANALYSIS_MIN_CONFIDENCE ?? 0.5),
    mock: env.AI_MOCK === "1" || isPlaceholderKey(apiKey),
  };
}
