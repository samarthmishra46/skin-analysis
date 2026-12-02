import { describe, expect, it } from "vitest";
import { cosine, keywordScore } from "../src/knowledge/embeddings";
import {
  concernGuidanceFromKb,
  ingredientRulesFromKb,
  type KbEntry,
} from "../src/knowledge/guidance";
import { buildAnalysisSystemPrompt, staticConcernGuidance } from "../src/prompts/analysis";
import { buildRankSystemPrompt, staticIngredientRules } from "../src/prompts/catalog";

const entry = (over: Partial<KbEntry>): KbEntry => ({
  kind: "concern",
  key: "dark_circles",
  version: 1,
  title: "",
  appearanceBySkinTone: "",
  lookAlikes: "",
  severityRubric: "",
  recommendedIngredients: [],
  avoidIngredients: [],
  redFlags: "",
  content: "",
  ...over,
});

describe("knowledge base → prompts", () => {
  it("falls back to the static taxonomy when nothing is published", () => {
    expect(concernGuidanceFromKb([])).toBe(staticConcernGuidance);
    expect(ingredientRulesFromKb([])).toBe(staticIngredientRules);
  });

  it("appends reviewed guidance under the right concern only", () => {
    const g = concernGuidanceFromKb([
      entry({
        appearanceBySkinTone:
          "On Fitzpatrick V–VI a deeper periorbital tone is often constitutional.",
        lookAlikes: "Shadow from deep-set eyes",
        recommendedIngredients: ["caffeine", "Hydroquinone 2%"],
      }),
    ])();
    const block = g.split("\n- ").find((l) => l.startsWith("dark_circles"))!;
    expect(block).toContain("Reviewed guidance");
    expect(block).toContain("constitutional");
    expect(block).toContain("Prefer: caffeine");
    expect(block).not.toMatch(/hydroquinone/i);
    const blackheads = g.split("\n").findIndex((l) => l.startsWith("- blackheads"));
    expect(g.split("\n")[blackheads + 1]).not.toContain("Reviewed guidance");
  });

  it("is deterministic (cache-friendly) and flows into the system prompts", () => {
    const kb = [
      entry({ severityRubric: "Mild: faint; severe: very dark." }),
      entry({
        kind: "ingredient_rule",
        key: "bp-retinoid",
        title: "BP and retinoids",
        content: "Use on alternate nights.",
      }),
    ];
    expect(buildAnalysisSystemPrompt(concernGuidanceFromKb(kb))).toBe(
      buildAnalysisSystemPrompt(concernGuidanceFromKb(kb)),
    );
    expect(buildAnalysisSystemPrompt(concernGuidanceFromKb(kb))).toContain("Mild: faint");
    expect(buildRankSystemPrompt(ingredientRulesFromKb(kb))).toContain(
      "BP and retinoids: Use on alternate nights.",
    );
  });
});

describe("search helpers", () => {
  it("cosine and keyword scores", () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
    expect(
      keywordScore("dark circles under eyes", "Dark circles appear under the eyes"),
    ).toBeCloseTo(1);
    expect(keywordScore("melasma", "dark circles")).toBe(0);
  });
});
