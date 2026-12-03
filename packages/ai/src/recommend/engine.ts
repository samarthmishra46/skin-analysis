/**
 * Recommendation engine (plan §5.2):
 *   prefilter (deterministic scoring, ~30 candidates) → model ranking (structured output) →
 *   validation (ids must exist, tier/slot/sunscreen/conflict rules) → backfill.
 * The deterministic ranker doubles as mock mode and as the fallback when the model fails.
 */

import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  CONCERNS,
  concernDisplayName,
  ConcernIdSchema,
  INGREDIENTS,
  TimeOfDaySchema,
  type ConcernFinding,
  type ConcernId,
  type IngredientId,
  type ProductEnrichment,
  type ProductStep,
  type RecommendationResult,
  type RecommendedProduct,
  type SkinAnalysis,
  type Tier,
} from "@repo/core";
import { z } from "zod";
import { getAnthropicClient } from "../client";
import { getAiConfig, type AiConfig } from "../config";
import { costUsd, type TokenUsage } from "../pricing";
import { xaiStructured } from "../xai";
import {
  buildRankSystemPrompt,
  RANK_PROMPT_VERSION,
  staticIngredientRules,
  type IngredientRulesProvider,
} from "../prompts/catalog";

// ------------------------------------------------------------------ types

export interface CatalogItem {
  id: string;
  externalId: string;
  title: string;
  url: string | null;
  imageUrl: string | null;
  priceMinor: number | null;
  currency: string;
  inStock: boolean;
  published: boolean;
  variants: {
    externalId: string;
    title: string;
    sku?: string | null;
    priceMinor?: number | null;
    inStock: boolean;
  }[];
  tags: ProductEnrichment | null;
}

export interface Candidate {
  item: CatalogItem;
  tags: ProductEnrichment;
  score: number;
  /** Shopper concerns this product targets, strongest first. */
  matches: ConcernId[];
}

export interface RecommendInput {
  analysis: SkinAnalysis;
  catalog: CatalogItem[];
  platform: "SHOPIFY" | "API";
  market: string;
  catalogVersion: string;
  config?: AiConfig;
  client?: Anthropic;
  /** Injected fetch for the xAI provider (tests). */
  fetchImpl?: typeof fetch;
  rules?: IngredientRulesProvider;
}

export interface RecommendOutput {
  result: RecommendationResult;
  model: string;
  promptVersion: string;
  usage: TokenUsage;
  costUsd: number;
  warnings: string[];
}

// ------------------------------------------------------------------ prefilter

const PLAN_WEIGHT = { 1: 1, 2: 0.6, 3: 0.3 } as const;
const BASIC_STEPS: ProductStep[] = ["cleanser", "moisturiser", "sunscreen"];
const SUN_CATEGORIES = new Set(["pigmentation", "post_acne", "ageing"]);

export function treatableConcerns(a: SkinAnalysis): ConcernFinding[] {
  return a.concerns
    .filter((c) => !c.redFlag)
    .sort((x, y) => y.score * y.confidence - x.score * x.confidence);
}

export function isStrongExfoliant(t: ProductEnrichment): boolean {
  const ids = t.actives.map((a) => a.ingredient);
  return (
    t.strength === "strong" &&
    (t.step === "exfoliant" ||
      ids.some(
        (i) =>
          i === "aha" ||
          i === "salicylic_acid" ||
          i === "retinal" ||
          i === "adapalene" ||
          i === "retinol",
      ))
  );
}

export function prefilter(
  analysis: SkinAnalysis,
  catalog: CatalogItem[],
  market: string,
  limit = 30,
): Candidate[] {
  const concerns = treatableConcerns(analysis);
  const weight = new Map(concerns.map((c) => [c.concernId, (c.score / 100) * c.confidence]));
  const plan = new Map(analysis.ingredientPlan.map((p) => [p.ingredient, PLAN_WEIGHT[p.priority]]));
  const sensitive = analysis.profile.sensitivity;
  const out: Candidate[] = [];

  for (const item of catalog) {
    const t = item.tags;
    if (!t || !item.inStock || !item.published) continue;
    if (
      t.actives.some(
        (a) =>
          a.ingredient && INGREDIENTS[a.ingredient].prescriptionIn?.includes(market.toUpperCase()),
      )
    )
      continue;
    if (
      sensitive &&
      (t.strength === "strong" || t.contraindications.some((c) => /sensitive/i.test(c)))
    )
      continue;

    const matches = t.targetsConcerns
      .filter((c) => weight.has(c))
      .sort((a, b) => weight.get(b)! - weight.get(a)!);
    const concernScore = matches.reduce((s, c) => s + weight.get(c)!, 0);
    const planScore = t.actives.reduce(
      (s, a) => s + (a.ingredient ? (plan.get(a.ingredient) ?? 0) : 0),
      0,
    );
    const skinFit =
      t.suitableSkinTypes.length === 0 || t.suitableSkinTypes.includes(analysis.profile.skinType)
        ? 0.3
        : -0.5;
    if (concernScore === 0 && planScore === 0 && !BASIC_STEPS.includes(t.step)) continue;
    out.push({ item, tags: t, matches, score: concernScore * 2 + planScore * 0.8 + skinFit });
  }

  out.sort((a, b) => b.score - a.score);
  const top = out.slice(0, limit);
  // Make sure the basics are available to the ranker even if they scored low.
  for (const step of BASIC_STEPS) {
    if (!top.some((c) => c.tags.step === step)) {
      const best = out.find((c) => c.tags.step === step);
      if (best) top.push(best);
    }
  }
  return top;
}

export function needsSunscreen(analysis: SkinAnalysis): boolean {
  return treatableConcerns(analysis).some(
    (c) => SUN_CATEGORIES.has(CONCERNS[c.concernId].category) || c.concernId === "sun_damage",
  );
}

// ------------------------------------------------------------------ picks + rules

export interface Pick {
  productId: string;
  tier: Tier;
  addressesConcerns: ConcernId[];
  reason: string;
  timeOfDay: "AM" | "PM" | "both";
  howToUse: string;
}

const STEP_HOW: Record<ProductStep, string> = {
  cleanser: "Massage onto damp skin for 30–60 seconds, then rinse.",
  toner: "Pat onto clean skin before serums.",
  exfoliant: "Use 2–3 nights a week on clean, dry skin; skip other strong actives that night.",
  serum: "Apply 2–3 drops to clean skin before moisturiser.",
  treatment: "Apply a thin layer to clean skin before moisturiser.",
  spot_treatment: "Dab onto individual spots only.",
  eye_cream: "Tap a rice-grain amount around the eye area.",
  moisturiser: "Apply evenly as the last step before sunscreen (AM) or at night.",
  sunscreen: "Apply two finger-lengths as the last morning step; reapply every 2–3 hours outdoors.",
  mask: "Use 1–2 times a week for 10–15 minutes.",
  other: "Use as directed on the pack.",
};

function defaultPick(c: Candidate, tier: Tier): Pick {
  const actives = c.tags.actives
    .filter((a) => a.ingredient)
    .map((a) => INGREDIENTS[a.ingredient as IngredientId].name.split(" (")[0]);
  const names = c.matches.slice(0, 2).map((m) => concernDisplayName(m).toLowerCase());
  const reason =
    c.tags.step === "sunscreen"
      ? "Daily sun protection keeps marks and lines from getting worse and protects your progress."
      : names.length
        ? `Helps with ${names.join(" and ")}${actives.length ? ` with ${actives.slice(0, 2).join(" and ")}` : ""}.`
        : `A ${c.tags.step} that suits your skin type and completes your routine.`;
  const tod = c.tags.timeOfDay;
  return {
    productId: c.item.id,
    tier,
    addressesConcerns: c.matches.slice(0, 3),
    reason,
    timeOfDay: tod,
    howToUse:
      STEP_HOW[c.tags.step] + (tod === "PM" && c.tags.step !== "exfoliant" ? " Night only." : ""),
  };
}

/** Slot rules: max one product per step, except two serums/treatments if AM and PM. */
function fitsSlot(c: Candidate, chosen: Candidate[]): boolean {
  const same = chosen.filter((x) => x.tags.step === c.tags.step);
  if (same.length === 0) return true;
  if ((c.tags.step === "serum" || c.tags.step === "treatment") && same.length === 1) {
    const other = same[0]!.tags.timeOfDay;
    return other !== c.tags.timeOfDay && other !== "both" && c.tags.timeOfDay !== "both";
  }
  return false;
}

function conflicts(c: Candidate, chosen: Candidate[]): boolean {
  return isStrongExfoliant(c.tags) && chosen.some((x) => isStrongExfoliant(x.tags));
}

/** Deterministic ranker: covers the top concerns first, then completes the routine. */
export function deterministicPicks(analysis: SkinAnalysis, candidates: Candidate[]): Pick[] {
  const chosen: Candidate[] = [];
  const tiers = new Map<string, Tier>();
  const ok = (c: Candidate) => !chosen.includes(c) && fitsSlot(c, chosen) && !conflicts(c, chosen);
  const add = (c: Candidate, tier: Tier) => {
    chosen.push(c);
    tiers.set(c.item.id, tier);
  };

  // Core: best product for each of the top concerns, then best overall.
  for (const concern of treatableConcerns(analysis)) {
    if (chosen.length >= 3) break;
    const best = candidates.find(
      (c) => ok(c) && c.matches.includes(concern.concernId) && c.tags.step !== "cleanser",
    );
    if (best) add(best, "core");
  }
  for (const c of candidates) if (chosen.length < 3 && ok(c)) add(c, "core");

  // Supporting: basics + sunscreen rule.
  if (needsSunscreen(analysis) && !chosen.some((c) => c.tags.step === "sunscreen")) {
    const spf = candidates.find((c) => c.tags.step === "sunscreen" && ok(c));
    if (spf) add(spf, "supporting");
  }
  for (const step of BASIC_STEPS) {
    if (chosen.length >= 6) break;
    if (chosen.some((c) => c.tags.step === step)) continue;
    const best = candidates.find((c) => c.tags.step === step && ok(c));
    if (best) add(best, "supporting");
  }
  // Optional: remaining high scorers with a concern match.
  for (const c of candidates) {
    if (chosen.length >= 8) break;
    if (c.matches.length && ok(c)) add(c, chosen.length < 6 ? "supporting" : "optional");
  }
  return chosen.map((c) => defaultPick(c, tiers.get(c.item.id)!));
}

const RankingSchema = z.object({
  picks: z.array(
    z.object({
      productId: z.string(),
      tier: z.enum(["core", "supporting", "optional"]),
      addressesConcerns: z.array(ConcernIdSchema),
      reason: z.string(),
      timeOfDay: TimeOfDaySchema,
      howToUse: z.string(),
    }),
  ),
  notes: z.array(z.string()),
});

/**
 * Enforce the plan's rules on model picks: drop hallucinated/duplicate ids, slot + conflict
 * rules, sunscreen rule, exactly 3 core, 5–8 total (backfilled from the deterministic picks).
 */
export function validatePicks(
  raw: Pick[],
  analysis: SkinAnalysis,
  candidates: Candidate[],
  warnings: string[] = [],
): Pick[] {
  const byId = new Map(candidates.map((c) => [c.item.id, c]));
  const treat = new Set(treatableConcerns(analysis).map((c) => c.concernId));
  const chosen: Candidate[] = [];
  const picks: Pick[] = [];
  const push = (p: Pick) => {
    const c = byId.get(p.productId)!;
    chosen.push(c);
    const addresses = p.addressesConcerns.filter(
      (id) => treat.has(id) && c.tags.targetsConcerns.includes(id),
    );
    picks.push({ ...p, addressesConcerns: addresses.length ? addresses : c.matches.slice(0, 3) });
  };

  for (const p of raw) {
    const c = byId.get(p.productId);
    if (!c) {
      warnings.push(`dropped unknown product id ${p.productId}`);
      continue;
    }
    if (chosen.includes(c)) continue;
    if (!fitsSlot(c, chosen) || conflicts(c, chosen)) {
      warnings.push(`dropped ${c.item.title}: slot/conflict rule`);
      continue;
    }
    if (picks.length >= 8) break;
    push(p);
  }

  const fallback = deterministicPicks(analysis, candidates);
  if (needsSunscreen(analysis) && !chosen.some((c) => c.tags.step === "sunscreen")) {
    const spf =
      fallback.find((p) => byId.get(p.productId)?.tags.step === "sunscreen") ??
      (() => {
        const c = candidates.find((x) => x.tags.step === "sunscreen" && fitsSlot(x, chosen));
        return c ? defaultPick(c, "supporting") : undefined;
      })();
    if (spf) {
      if (picks.length >= 8) {
        picks.pop();
        chosen.pop();
      }
      push({ ...spf, tier: "supporting" });
      warnings.push("added sunscreen (rule)");
    }
  }
  for (const p of fallback) {
    if (picks.length >= 5) break;
    const c = byId.get(p.productId)!;
    if (!chosen.includes(c) && fitsSlot(c, chosen) && !conflicts(c, chosen)) {
      push(p);
      warnings.push(`backfilled ${c.item.title}`);
    }
  }

  // Exactly three core (when there are at least three picks): promote by score, demote extras.
  const score = (p: Pick) => byId.get(p.productId)!.score;
  let core = picks.filter((p) => p.tier === "core");
  if (core.length > 3) {
    core
      .sort((a, b) => score(b) - score(a))
      .slice(3)
      .forEach((p) => (p.tier = "supporting"));
  } else if (core.length < 3) {
    const promotable = picks
      .filter((p) => p.tier !== "core" && byId.get(p.productId)!.tags.step !== "sunscreen")
      .sort((a, b) => score(b) - score(a));
    while (core.length < 3 && promotable.length) {
      const p = promotable.shift()!;
      p.tier = "core";
      core = [...core, p];
    }
  }
  const order: Record<Tier, number> = { core: 0, supporting: 1, optional: 2 };
  return picks.sort((a, b) => order[a.tier] - order[b.tier] || score(b) - score(a));
}

// ------------------------------------------------------------------ output mapping

function shopifyNumericId(gid: string): string {
  return /(\d+)$/.exec(gid)?.[1] ?? gid;
}

export function toRecommended(
  p: Pick,
  c: Candidate,
  platform: "SHOPIFY" | "API",
): RecommendedProduct {
  const variant = c.item.variants.find((v) => v.inStock) ?? c.item.variants[0] ?? null;
  return {
    productId: c.item.id,
    variantId: variant?.externalId ?? null,
    cartId: variant
      ? platform === "SHOPIFY"
        ? shopifyNumericId(variant.externalId)
        : variant.externalId
      : platform === "API"
        ? c.item.externalId
        : null,
    sku: variant?.sku ?? null,
    title: c.item.title,
    imageUrl: c.item.imageUrl,
    url: c.item.url,
    priceMinor: variant?.priceMinor ?? c.item.priceMinor,
    currency: c.item.currency,
    step: c.tags.step,
    tier: p.tier,
    addressesConcerns: p.addressesConcerns,
    reason: p.reason,
    timeOfDay: p.timeOfDay,
    howToUse: p.howToUse,
  };
}

export function missingConcerns(
  analysis: SkinAnalysis,
  products: RecommendedProduct[],
  market: string,
): RecommendationResult["missing"] {
  const covered = new Set(products.flatMap((p) => p.addressesConcerns));
  return treatableConcerns(analysis)
    .filter((c) => !covered.has(c.concernId))
    .slice(0, 5)
    .map((c) => {
      const planned = analysis.ingredientPlan
        .filter((p) => p.targetsConcerns.includes(c.concernId))
        .map((p) => p.ingredient);
      const ingredients = [...new Set([...planned, ...CONCERNS[c.concernId].helpfulIngredients])]
        .filter((i) => !INGREDIENTS[i].prescriptionIn?.includes(market.toUpperCase()))
        .slice(0, 3);
      return { concernId: c.concernId, ingredients };
    })
    .filter((m) => m.ingredients.length > 0);
}

// ------------------------------------------------------------------ orchestrator

const SYSTEM_CACHE = new WeakMap<IngredientRulesProvider, string>();

function compactCandidate(c: Candidate) {
  return {
    id: c.item.id,
    title: c.item.title,
    step: c.tags.step,
    actives: c.tags.actives.map((a) => (a.percent ? `${a.name} ${a.percent}%` : a.name)),
    targets: c.tags.targetsConcerns,
    strength: c.tags.strength,
    timeOfDay: c.tags.timeOfDay,
    skinTypes: c.tags.suitableSkinTypes,
    contraindications: c.tags.contraindications,
    price: c.item.priceMinor !== null ? c.item.priceMinor / 100 : null,
  };
}

export async function recommendProducts(input: RecommendInput): Promise<RecommendOutput> {
  const config = input.config ?? getAiConfig();
  const warnings: string[] = [];
  const usage: TokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationTokens: 0,
    cacheReadTokens: 0,
  };
  const candidates = prefilter(input.analysis, input.catalog, input.market);
  let model = "deterministic";
  let picks: Pick[];
  let notes: string[] = [];
  let providerCost: number | undefined;

  if (candidates.length === 0) {
    picks = [];
  } else if (config.mock) {
    picks = deterministicPicks(input.analysis, candidates);
  } else {
    try {
      const rules = input.rules ?? staticIngredientRules;
      let system = SYSTEM_CACHE.get(rules);
      if (!system) {
        system = buildRankSystemPrompt(rules);
        SYSTEM_CACHE.set(rules, system);
      }
      const shopper = {
        profile: {
          skinType: input.analysis.profile.skinType,
          sensitivity: input.analysis.profile.sensitivity,
        },
        concerns: treatableConcerns(input.analysis).map((c) => ({
          id: c.concernId,
          name: CONCERNS[c.concernId].name,
          severity: c.severity,
          score: c.score,
        })),
        ingredientPlan: input.analysis.ingredientPlan.map((p) => ({
          ingredient: p.ingredient,
          priority: p.priority,
          timeOfDay: p.timeOfDay,
        })),
        sunscreenRequired: needsSunscreen(input.analysis),
      };
      const userText = `Shopper:\n${JSON.stringify(shopper)}\n\nCandidate products:\n${JSON.stringify(candidates.map(compactCandidate))}`;
      const effort = config.rankEffort;
      // Hard budget: a shopper is waiting on this. On timeout the deterministic ranker answers.
      const budget = AbortSignal.timeout(config.rankTimeoutMs);
      if (config.provider === "xai") {
        const out = await xaiStructured({
          config,
          model: config.rankModel,
          signal: budget,
          system,
          content: [{ type: "input_text", text: userText }],
          schema: RankingSchema,
          schemaName: "ranking",
          effort,
          maxOutputTokens: 8000,
          fetchImpl: input.fetchImpl,
        });
        usage.inputTokens += out.usage.inputTokens;
        usage.outputTokens += out.usage.outputTokens;
        usage.cacheReadTokens += out.usage.cacheReadTokens;
        model = out.model;
        providerCost = out.costUsd;
        if (out.refused || out.truncated || !out.text)
          throw new Error(`ranking returned ${out.refused ? "refusal" : "incomplete output"}`);
        const ranked = RankingSchema.parse(JSON.parse(out.text));
        picks = validatePicks(ranked.picks, input.analysis, candidates, warnings);
        notes = ranked.notes.slice(0, 3);
      } else {
        const client = input.client ?? getAnthropicClient(config);
        const msg = await client.beta.messages.parse(
          {
            model: config.rankModel,
            max_tokens: 8000,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
            messages: [
              {
                role: "user",
                content: userText,
              },
            ],
            output_config: {
              effort,
              format: betaZodOutputFormat(RankingSchema),
            },
          },
          { signal: budget, maxRetries: 0 },
        );
        usage.inputTokens += msg.usage.input_tokens;
        usage.outputTokens += msg.usage.output_tokens;
        usage.cacheCreationTokens += msg.usage.cache_creation_input_tokens ?? 0;
        usage.cacheReadTokens += msg.usage.cache_read_input_tokens ?? 0;
        model = msg.model;
        if (msg.stop_reason === "refusal" || !msg.parsed_output)
          throw new Error(`ranking returned ${msg.stop_reason}`);
        picks = validatePicks(msg.parsed_output.picks, input.analysis, candidates, warnings);
        notes = msg.parsed_output.notes.slice(0, 3);
      }
    } catch (err) {
      warnings.push(
        `ranking model failed (${err instanceof Error ? err.message : String(err)}); used deterministic ranking`,
      );
      picks = deterministicPicks(input.analysis, candidates);
    }
  }

  const byId = new Map(candidates.map((c) => [c.item.id, c]));
  const products = picks.map((p) => toRecommended(p, byId.get(p.productId)!, input.platform));
  return {
    result: {
      products,
      missing: missingConcerns(input.analysis, products, input.market),
      notes,
      catalogVersion: input.catalogVersion,
    },
    model: config.mock ? "mock" : model,
    promptVersion: RANK_PROMPT_VERSION,
    usage,
    costUsd: providerCost ?? costUsd(model, usage),
    warnings,
  };
}
