/**
 * Deterministic post-processing of model output. The schema guarantees shape; this enforces the
 * product rules the schema can't express (safety, market restrictions, consistency).
 */

import {
  CONCERNS,
  RED_FLAG_TIP,
  findProhibitedActives,
  INGREDIENTS,
  PARAMETER_IDS,
  severityFromScore,
  type ConcernId,
  type SkinAnalysis,
} from "@repo/core";

/** Condition names consumer tips must never use (cosmetic product, not a diagnosis). */
const DISEASE_WORDS =
  /\b(melasma|rosacea|eczema|psoriasis|melanoma|carcinoma|dermatitis|acne vulgaris|infection)\b/i;

export const DISCLAIMER = "This is a cosmetic analysis, not a medical diagnosis.";

export interface SanitizeOptions {
  /** ISO country code of the brand's market (ingredient restrictions). */
  market: string;
  showSkinAge: boolean;
  minConfidence: number;
}

export interface SanitizeResult {
  analysis: SkinAnalysis;
  warnings: string[];
}

export function sanitizeAnalysis(input: SkinAnalysis, opts: SanitizeOptions): SanitizeResult {
  const warnings: string[] = [];
  const a = structuredClone(input);

  // Findings: confidence floor, red-flag enforcement, severity/score consistency, dedupe.
  const seen = new Set<string>();
  a.concerns = a.concerns.filter((c) => {
    if (c.confidence < opts.minConfidence) {
      warnings.push(`dropped low-confidence ${c.concernId} (${c.confidence})`);
      return false;
    }
    const key = `${c.concernId}:${[...c.zones].sort().join(",")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  for (const c of a.concerns) {
    const def = CONCERNS[c.concernId];
    if (def.alwaysRedFlag && !c.redFlag) {
      c.redFlag = true;
      c.redFlagReason ??= c.concernId === "nodulocystic_acne" ? "severe_cystic_acne" : "other";
    }
    if (c.redFlag) c.redFlagReason ??= "other";
    if (!c.redFlag) c.redFlagReason = null;
    const banded = severityFromScore(c.score);
    if (banded !== c.severity) {
      warnings.push(`severity ${c.severity} → ${banded} for ${c.concernId} (score ${c.score})`);
      c.severity = banded;
    }
    if (!def.subtypes?.some((s) => s.id === c.subtype)) c.subtype = null;
    const bad = findProhibitedActives(c.observation);
    if (bad.length) {
      warnings.push(`removed prohibited actives from observation: ${bad.join(", ")}`);
      c.observation = `Signs of ${def.name.toLowerCase()}.`;
    }
  }

  // Parameters: exactly one per id, clamped; missing ones default to neutral.
  const byId = new Map(a.parameters.map((p) => [p.id, p.score]));
  a.parameters = PARAMETER_IDS.map((id) => {
    if (!byId.has(id)) warnings.push(`parameter ${id} missing; defaulted to 50`);
    return { id, score: Math.round(Math.min(100, Math.max(0, byId.get(id) ?? 50))) };
  });

  // Ingredient plan: only reported, non-red-flag concerns; respect market prescription rules.
  const treatable = new Set<ConcernId>(
    a.concerns.filter((c) => !c.redFlag).map((c) => c.concernId),
  );
  const market = opts.market.toUpperCase();
  const usedIngredients = new Set<string>();
  a.ingredientPlan = a.ingredientPlan
    .map((item) => ({
      ...item,
      targetsConcerns: item.targetsConcerns.filter((id) => treatable.has(id)),
    }))
    .filter((item) => {
      if (INGREDIENTS[item.ingredient].prescriptionIn?.includes(market)) {
        warnings.push(`removed ${item.ingredient}: prescription-only in ${market}`);
        return false;
      }
      if (item.targetsConcerns.length === 0 && item.ingredient !== "broad_spectrum_spf")
        return false;
      if (usedIngredients.has(item.ingredient)) return false;
      usedIngredients.add(item.ingredient);
      return true;
    })
    .map((item) => {
      if (item.cautions && findProhibitedActives(item.cautions).length) item.cautions = null;
      return item;
    });
  if (a.ingredientPlan.length > 0 && !usedIngredients.has("broad_spectrum_spf")) {
    a.ingredientPlan.push({
      ingredient: "broad_spectrum_spf",
      targetsConcerns: [...treatable].slice(0, 3),
      priority: 1,
      timeOfDay: "AM",
      cautions: null,
    });
  }
  // A bare SPF entry needs at least one target to satisfy the schema.
  a.ingredientPlan = a.ingredientPlan.filter((i) => i.targetsConcerns.length > 0);

  a.routineNotes = a.routineNotes.filter((n) => findProhibitedActives(n).length === 0);

  // Category tips: one entry per category, ≤3 short tips, no prohibited/Rx actives, no
  // disease names; categories with a red flag get the dermatologist note instead.
  const rxNames = Object.values(INGREDIENTS)
    .filter((i) => i.prescriptionIn?.includes(market))
    .map((i) => i.name.toLowerCase());
  const flaggedCategories = new Set(
    a.concerns.filter((c) => c.redFlag).map((c) => CONCERNS[c.concernId].parameter),
  );
  const seenCategories = new Set<string>();
  a.categoryNotes = (a.categoryNotes ?? [])
    .filter((n) => !seenCategories.has(n.id) && seenCategories.add(n.id))
    .map((n) => {
      if (flaggedCategories.has(n.id)) return { id: n.id, tips: [RED_FLAG_TIP] };
      const tips = n.tips
        .map((t) => t.trim())
        .filter((t) => {
          if (!t) return false;
          const lower = t.toLowerCase();
          if (findProhibitedActives(t).length || rxNames.some((r) => lower.includes(r))) {
            warnings.push(`dropped category tip for ${n.id}: restricted active`);
            return false;
          }
          if (DISEASE_WORDS.test(t)) {
            warnings.push(`dropped category tip for ${n.id}: names a condition`);
            return false;
          }
          return true;
        })
        .map((t) => (t.length > 220 ? `${t.slice(0, 217).trimEnd()}…` : t))
        .slice(0, 3);
      return { id: n.id, tips };
    })
    .filter((n) => n.tips.length > 0);
  a.strengths = a.strengths.filter((s) => findProhibitedActives(s).length === 0);

  a.profile.overallScore = Math.round(Math.min(100, Math.max(0, a.profile.overallScore)));
  if (!opts.showSkinAge) a.profile.skinAgeEstimate = null;

  if (!a.imageQuality.usable) {
    a.concerns = [];
    a.ingredientPlan = [];
    a.strengths = [];
    a.categoryNotes = [];
  }

  a.disclaimer = DISCLAIMER;
  return { analysis: a, warnings };
}
