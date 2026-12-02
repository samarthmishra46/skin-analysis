/**
 * Knowledge-base → prompt text (plan §6). Output must be deterministic for a given KB so the
 * system prompt stays byte-identical across scans (prompt caching).
 */
import { findProhibitedActives } from "@repo/core";
import type { ConcernGuidanceProvider } from "../prompts/analysis";
import { staticConcernGuidance } from "../prompts/analysis";
import { staticIngredientRules, type IngredientRulesProvider } from "../prompts/catalog";

/** The fields of a published KB entry the prompts use (structurally matches @repo/db KnowledgeEntry). */
export interface KbEntry {
  kind: "concern" | "ingredient_rule";
  key: string;
  version: number;
  title: string;
  appearanceBySkinTone: string;
  lookAlikes: string;
  severityRubric: string;
  recommendedIngredients: string[];
  avoidIngredients: string[];
  redFlags: string;
  content: string;
}

const clean = (s: string, max = 1200) => s.replace(/\s+/g, " ").trim().slice(0, max);

/** Never let KB text smuggle prescription actives into the "recommend" lists. */
function safeList(list: string[]): string[] {
  return list.filter((x) => findProhibitedActives(x).length === 0).map((x) => clean(x, 60));
}

export function concernGuidanceFromKb(entries: readonly KbEntry[]): ConcernGuidanceProvider {
  const byKey = new Map(entries.filter((e) => e.kind === "concern").map((e) => [e.key, e]));
  if (byKey.size === 0) return staticConcernGuidance;
  const base = staticConcernGuidance().split("\n");
  const text = base
    .map((line) => {
      const id = /^- ([a-z_]+) —/.exec(line)?.[1];
      const e = id ? byKey.get(id) : undefined;
      if (!e) return line;
      const parts = [
        e.appearanceBySkinTone && `On different skin tones: ${clean(e.appearanceBySkinTone)}`,
        e.lookAlikes && `Don't confuse with: ${clean(e.lookAlikes)}`,
        e.severityRubric && `Severity: ${clean(e.severityRubric)}`,
        e.redFlags && `Red flags: ${clean(e.redFlags)}`,
        safeList(e.recommendedIngredients).length &&
          `Prefer: ${safeList(e.recommendedIngredients).join(", ")}`,
        safeList(e.avoidIngredients).length && `Avoid: ${safeList(e.avoidIngredients).join(", ")}`,
        e.content && clean(e.content, 800),
      ].filter(Boolean);
      return parts.length ? `${line}\n    Reviewed guidance: ${parts.join(" | ")}` : line;
    })
    .join("\n");
  return () => text;
}

export function ingredientRulesFromKb(entries: readonly KbEntry[]): IngredientRulesProvider {
  const rules = entries
    .filter((e) => e.kind === "ingredient_rule" && e.content.trim())
    .map((e) => `- ${clean(e.title || e.key, 80)}: ${clean(e.content, 600)}`);
  if (!rules.length) return staticIngredientRules;
  const text = `${staticIngredientRules()}\n${rules.join("\n")}`;
  return () => text;
}
