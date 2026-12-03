/**
 * Server-only AI configuration. Never import from client components: it reads the API key.
 */

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

const EFFORTS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];

function effortFromEnv(value: string | undefined, fallback: Effort): Effort {
  return EFFORTS.includes(value as Effort) ? (value as Effort) : fallback;
}

function positive(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return n > 0 ? n : fallback;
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
  /**
   * Hard budget for one analysis, retries included (ANALYSIS_TIMEOUT_MS, default 90 s). Keeps a
   * scan inside the scan route's 120 s maxDuration and the 110 s SSE window.
   */
  analysisTimeoutMs: number;
  enrichEffort: Effort;
  /** Product ranking ("Treat these issues"): model, effort and a hard time budget. */
  rankModel: string;
  rankEffort: Effort;
  /** After this the deterministic ranker answers instead (keeps the shopper from waiting). */
  rankTimeoutMs: number;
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
  const model = xai ? env.XAI_MODEL || "grok-4.7" : env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
  const enrichModel = xai
    ? env.XAI_ENRICH_MODEL || "grok-4.3"
    : env.ANTHROPIC_ENRICH_MODEL || "claude-haiku-5-5";
  return {
    provider,
    apiKey,
    model,
    enrichModel,
    // "low": same core findings as "medium" in a live benchmark (Dec 2026, grok-4.7, results
    // within the run-to-run spread) at ~30 s instead of ~75 s. Raise it for evals if wanted.
    analysisEffort: effortFromEnv(env.ANALYSIS_EFFORT, "low"),
    analysisTimeoutMs: positive(env.ANALYSIS_TIMEOUT_MS, 90_000),
    enrichEffort: effortFromEnv(env.ENRICH_EFFORT, "low"),
    // Ranking picks from ≤30 prefiltered products and is validated deterministically, so the
    // cheaper model does it: same picks as the main model on a live test, ~1/3 cost, ~2× faster.
    rankModel: (xai ? env.XAI_RANK_MODEL : env.ANTHROPIC_RANK_MODEL) || enrichModel,
    rankEffort: effortFromEnv(env.RANK_EFFORT, "low"),
    rankTimeoutMs: positive(env.RANK_TIMEOUT_MS, 40_000),
    minConfidence: Number(env.ANALYSIS_MIN_CONFIDENCE ?? 0.5),
    mock: env.AI_MOCK === "1" || isPlaceholderKey(apiKey),
  };
}
