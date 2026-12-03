import { describe, expect, it } from "vitest";
import { forwardOnly, stageFromPartialJson } from "../src/progress";
import { PARAMETER_IDS, RED_FLAG_TIP } from "@repo/core";
import { DISCLAIMER, sanitizeAnalysis } from "../src/sanitize";
import { sampleAnalysis } from "./helpers";

const opts = { market: "IN", showSkinAge: false, minConfidence: 0.5 };

describe("sanitizeAnalysis", () => {
  it("drops low-confidence findings and fills every parameter", () => {
    const { analysis } = sanitizeAnalysis(sampleAnalysis(), opts);
    expect(analysis.concerns.map((c) => c.concernId)).toEqual(["blackheads"]);
    expect(analysis.parameters.map((p) => p.id)).toEqual([...PARAMETER_IDS]);
  });

  it("removes ingredients that are prescription-only in the market, keeps them elsewhere", () => {
    expect(
      sanitizeAnalysis(sampleAnalysis(), opts).analysis.ingredientPlan.map((i) => i.ingredient),
    ).not.toContain("adapalene");
    expect(
      sanitizeAnalysis(sampleAnalysis(), { ...opts, market: "US" }).analysis.ingredientPlan.map(
        (i) => i.ingredient,
      ),
    ).toContain("adapalene");
  });

  it("adds sunscreen when actives are recommended", () => {
    const plan = sanitizeAnalysis(sampleAnalysis(), opts).analysis.ingredientPlan;
    expect(plan.find((i) => i.ingredient === "broad_spectrum_spf")?.timeOfDay).toBe("AM");
  });

  it("strips prohibited actives, hides skin age when disabled, forces the disclaimer", () => {
    const { analysis } = sanitizeAnalysis(sampleAnalysis(), opts);
    expect(analysis.routineNotes.join(" ")).not.toMatch(/tretinoin/i);
    expect(analysis.profile.skinAgeEstimate).toBeNull();
    expect(analysis.disclaimer).toBe(DISCLAIMER);
    expect(
      sanitizeAnalysis(sampleAnalysis(), { ...opts, showSkinAge: true }).analysis.profile
        .skinAgeEstimate,
    ).toBe(29);
  });

  it("cleans category tips: dedupe, no restricted actives or condition names", () => {
    const { analysis } = sanitizeAnalysis(sampleAnalysis(), { ...opts, market: "IN" });
    expect(analysis.categoryNotes).toEqual([
      { id: "pores", tips: ["Use a salicylic acid cleanser."] },
      { id: "acne", tips: ["Keep it gentle."] },
    ]);
  });

  it("swaps category tips for the dermatologist note when the category has a red flag", () => {
    const a = sampleAnalysis();
    a.concerns.push({
      concernId: "nodulocystic_acne",
      severity: "severe",
      score: 80,
      confidence: 0.9,
      zones: ["left_cheek"],
      points: [],
      shape: "point",
      subtype: null,
      observation: "Deep breakouts on the cheek.",
      redFlag: true,
      redFlagReason: "severe_cystic_acne",
    });
    const notes = sanitizeAnalysis(a, opts).analysis.categoryNotes;
    expect(notes.find((n) => n.id === "acne")?.tips).toEqual([RED_FLAG_TIP]);
  });

  it("enforces red flags and keeps them out of the ingredient plan", () => {
    const a = sampleAnalysis();
    a.concerns.push({
      concernId: "nodulocystic_acne",
      severity: "severe",
      score: 80,
      confidence: 0.9,
      zones: ["left_cheek"],
      points: [],
      shape: "point",
      subtype: null,
      observation: "Deep breakouts on the cheek.",
      redFlag: false,
      redFlagReason: null,
    });
    a.ingredientPlan.push({
      ingredient: "benzoyl_peroxide",
      targetsConcerns: ["nodulocystic_acne"],
      priority: 1,
      timeOfDay: "PM",
      cautions: null,
    });
    const { analysis } = sanitizeAnalysis(a, opts);
    const flagged = analysis.concerns.find((c) => c.concernId === "nodulocystic_acne")!;
    expect(flagged.redFlag).toBe(true);
    expect(flagged.redFlagReason).toBe("severe_cystic_acne");
    expect(analysis.ingredientPlan.flatMap((i) => i.targetsConcerns)).not.toContain(
      "nodulocystic_acne",
    );
  });

  it("re-bands severity from the score and clears invalid subtypes", () => {
    const a = sampleAnalysis();
    a.concerns[0]!.severity = "severe";
    a.concerns[0]!.subtype = "pigmented";
    const c = sanitizeAnalysis(a, opts).analysis.concerns[0]!;
    expect(c.severity).toBe("moderate");
    expect(c.subtype).toBeNull();
  });

  it("clears findings when the image is unusable", () => {
    const a = sampleAnalysis();
    a.imageQuality = { usable: false, issues: ["Too dark"] };
    const { analysis } = sanitizeAnalysis(a, opts);
    expect(analysis.concerns).toEqual([]);
    expect(analysis.ingredientPlan).toEqual([]);
  });
});

describe("progress", () => {
  it("maps partial JSON to stages", () => {
    expect(stageFromPartialJson("")).toBe("mapping_zones");
    expect(stageFromPartialJson('{"imageQuality":{},"profile":{')).toBe("analysing_texture");
    expect(stageFromPartialJson('..."concerns":[{"concernId":"dark_spots"')).toBe(
      "checking_pigmentation",
    );
    expect(stageFromPartialJson('..."concerns":[{"concernId":"fine_lines"')).toBe(
      "evaluating_lines",
    );
    expect(stageFromPartialJson('..."strengths":["')).toBe("building_profile");
  });

  it("only moves forward", () => {
    const seen: string[] = [];
    const p = forwardOnly((s) => {
      seen.push(s);
    });
    p("analysing_texture");
    p("mapping_zones");
    p("analysing_texture");
    p("building_profile");
    expect(seen).toEqual(["analysing_texture", "building_profile"]);
  });
});
