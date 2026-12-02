/**
 * Catalog enrichment (plan §5.1): one cheap model call per product content hash.
 */

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ProductEnrichmentSchema, type ProductEnrichment } from "@repo/core";
import { getAnthropicClient } from "../client";
import { getAiConfig, type AiConfig } from "../config";
import { costUsd } from "../pricing";
import { buildEnrichSystemPrompt, ENRICH_PROMPT_VERSION } from "../prompts/catalog";
import { XaiApiError, xaiStructured } from "../xai";
import { heuristicEnrichment, type EnrichableProduct } from "./heuristics";

export interface EnrichResult {
  tags: ProductEnrichment;
  source: "model" | "heuristic";
  model: string;
  promptVersion: string;
  costUsd: number;
  warning?: string;
}

const SYSTEM = buildEnrichSystemPrompt();

export async function enrichProduct(
  product: EnrichableProduct,
  opts: { config?: AiConfig; client?: Anthropic; fetchImpl?: typeof fetch } = {},
): Promise<EnrichResult> {
  const config = opts.config ?? getAiConfig();
  const fallback = (warning?: string): EnrichResult => ({
    tags: heuristicEnrichment(product),
    source: "heuristic",
    model: "heuristic",
    promptVersion: ENRICH_PROMPT_VERSION,
    costUsd: 0,
    warning,
  });
  if (config.mock) return fallback();

  try {
    const payload = {
      title: product.title,
      productType: product.productType ?? null,
      tags: product.tags ?? [],
      description: (product.description ?? "").slice(0, 4000),
      ingredients: (product.ingredients ?? "").slice(0, 3000) || null,
    };
    if (config.provider === "xai") {
      const out = await xaiStructured({
        config,
        model: config.enrichModel,
        system: SYSTEM,
        content: [{ type: "input_text", text: `Tag this product:\n${JSON.stringify(payload)}` }],
        schema: ProductEnrichmentSchema,
        schemaName: "product_enrichment",
        effort: config.enrichEffort,
        maxOutputTokens: 4000,
        fetchImpl: opts.fetchImpl,
      });
      if (out.refused || out.truncated || !out.text)
        return fallback(`model returned ${out.refused ? "refusal" : "incomplete output"}`);
      const tags = ProductEnrichmentSchema.parse(JSON.parse(out.text));
      return {
        tags: { ...tags, targetsConcerns: [...new Set(tags.targetsConcerns)].slice(0, 8) },
        source: "model",
        model: out.model,
        promptVersion: ENRICH_PROMPT_VERSION,
        costUsd: out.costUsd,
      };
    }
    const client = opts.client ?? getAnthropicClient(config);
    const msg = await client.messages.parse({
      model: config.enrichModel,
      max_tokens: 4000,
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: `Tag this product:\n${JSON.stringify(payload)}` }],
      output_config: {
        effort: config.enrichEffort,
        format: zodOutputFormat(ProductEnrichmentSchema),
      },
    });
    if (msg.stop_reason === "refusal" || !msg.parsed_output)
      return fallback(`model returned ${msg.stop_reason}`);
    const tags = ProductEnrichmentSchema.parse(msg.parsed_output);
    return {
      tags: { ...tags, targetsConcerns: [...new Set(tags.targetsConcerns)].slice(0, 8) },
      source: "model",
      model: msg.model,
      promptVersion: ENRICH_PROMPT_VERSION,
      costUsd: costUsd(msg.model, {
        inputTokens: msg.usage.input_tokens,
        outputTokens: msg.usage.output_tokens,
        cacheCreationTokens: msg.usage.cache_creation_input_tokens ?? 0,
        cacheReadTokens: msg.usage.cache_read_input_tokens ?? 0,
      }),
    };
  } catch (err) {
    const reason =
      err instanceof Anthropic.APIError || err instanceof XaiApiError
        ? `API ${err.status || "error"}`
        : err instanceof Error
          ? err.message
          : String(err);
    return fallback(`enrichment model failed (${reason}); used heuristic tags`);
  }
}
