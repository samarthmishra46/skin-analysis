import { describe, expect, it } from "vitest";
import {
  buildCategoryViews,
  CATEGORIES,
  categoryGrade,
  CORE_CATEGORY_IDS,
  gradeFromScore,
  gradeWord,
  RED_FLAG_TIP,
  SKIN_TONE_LABELS,
} from "../src/categories";
import { CONCERN_IDS, CONCERNS } from "../src/concerns";
import { findProhibitedActives, INGREDIENTS } from "../src/ingredients";
import { PARAMETER_IDS } from "../src/parameters";
import type { ConcernFinding, SkinAnalysis } from "../src/schemas/analysis";
import { samplePointsInShape, seededRandom, zoneShape, pointInShape } from "../src/geometry";
import { canonicalLandmarks } from "./canonical";

function finding(over: Partial<ConcernFinding>): ConcernFinding {
  return {
    concernId: "enlarged_pores",
    severity: "moderate",
    score: 50,
    confidence: 0.8,
    zones: ["nose_tip"],
    points: [],
    shape: "point",
    subtype: null,
    observation: "x",
    redFlag: false,
    redFlagReason: null,
    ...over,
  };
}

const base: Pick<SkinAnalysis, "parameters" | "concerns" | "categoryNotes"> = {
  parameters: PARAMETER_IDS.map((id) => ({ id, score: 90 })),
  concerns: [],
  categoryNotes: [],
};

describe("grades", () => {
  it("bands parameter scores (higher = better)", () => {
    expect(gradeFromScore(100)).toBe("A");
    expect(gradeFromScore(75)).toBe("A");
    expect(gradeFromScore(74)).toBe("B");
    expect(gradeFromScore(50)).toBe("B");
    expect(gradeFromScore(49)).toBe("C");
    expect(gradeFromScore(24)).toBe("D");
  });

  it("takes the worse of the score band and the worst finding", () => {
    expect(categoryGrade(95, [])).toBe("A");
    expect(categoryGrade(95, [finding({ severity: "mild" })])).toBe("B");
    expect(categoryGrade(95, [finding({ severity: "severe" })])).toBe("D");
    expect(categoryGrade(30, [finding({ severity: "mild" })])).toBe("C");
  });

  it("uses the category's word for grade A", () => {
    expect(gradeWord("texture", "A")).toBe("Smooth");
    expect(gradeWord("acne", "A")).toBe("None");
    expect(gradeWord("acne", "C")).toBe("Moderate");
  });
});

describe("buildCategoryViews", () => {
  it("always returns the core tabs in order", () => {
    expect(buildCategoryViews(base).map((v) => v.id)).toEqual([...CORE_CATEGORY_IDS]);
  });

  it("adds an extra tab only when it has findings", () => {
    const views = buildCategoryViews({
      ...base,
      concerns: [finding({ concernId: "dryness", shape: "area", zones: ["left_cheek"] })],
    });
    expect(views.map((v) => v.id)).toContain("hydration");
    expect(views.map((v) => v.id)).not.toContain("firmness");
  });

  it("groups findings by parameter and never shows grade A with findings", () => {
    const views = buildCategoryViews({
      ...base,
      concerns: [finding({ concernId: "blackheads", severity: "mild", score: 20 })],
    });
    const blackheads = views.find((v) => v.id === "blackheads")!;
    expect(blackheads.findings).toHaveLength(1);
    expect(blackheads.grade).toBe("B");
    expect(views.find((v) => v.id === "pores")!.findings).toHaveLength(0);
  });

  it("gives eye bags, fine lines, skin tone and scars their own tabs", () => {
    const views = buildCategoryViews({
      ...base,
      concerns: [
        finding({ concernId: "under_eye_puffiness", zones: ["left_under_eye"], shape: "area" }),
        finding({ concernId: "fine_lines", zones: ["left_under_eye"], shape: "area" }),
        finding({ concernId: "uneven_skin_tone", zones: ["left_cheek"], shape: "area" }),
        finding({ concernId: "atrophic_acne_scars", zones: ["left_cheek"] }),
      ],
    });
    const tab = (id: string) => views.find((v) => v.id === id)!;
    expect(tab("eye_bags").findings.map((f) => f.concernId)).toEqual(["under_eye_puffiness"]);
    expect(tab("fine_lines").findings.map((f) => f.concernId)).toEqual(["fine_lines"]);
    expect(tab("skin_tone").findings.map((f) => f.concernId)).toEqual(["uneven_skin_tone"]);
    expect(tab("scars").findings.map((f) => f.concernId)).toEqual(["atrophic_acne_scars"]);
    expect(tab("dark_circles").findings).toHaveLength(0);
    expect(tab("wrinkles").findings).toHaveLength(0);
    expect(gradeWord("skin_tone", "A")).toBe("Even");
  });

  it("prefers the analysis tips, falls back to built-in ones, and handles old scans", () => {
    const own = buildCategoryViews({
      ...base,
      categoryNotes: [{ id: "acne", tips: ["Custom tip"] }],
    });
    expect(own[0]!.tips).toEqual(["Custom tip"]);
    const old = buildCategoryViews({ parameters: base.parameters, concerns: [] });
    expect(old[0]!.tips).toEqual(CATEGORIES.acne.tips.clear);
  });

  it("replaces tips with the dermatologist note when a finding is a red flag", () => {
    const views = buildCategoryViews({
      ...base,
      concerns: [
        finding({ concernId: "nodulocystic_acne", severity: "severe", score: 80, redFlag: true }),
      ],
      categoryNotes: [{ id: "acne", tips: ["Use a product"] }],
    });
    const acne = views.find((v) => v.id === "acne")!;
    expect(acne.redFlag).toBe(true);
    expect(acne.tips).toEqual([RED_FLAG_TIP]);
  });
});

describe("category copy", () => {
  it("every concern with a parameter lands in a category", () => {
    for (const id of CONCERN_IDS) {
      const p = CONCERNS[id].parameter;
      if (p) expect(CATEGORIES[p]).toBeDefined();
    }
  });

  it("fallback tips name no prohibited or prescription-only (IN) actives", () => {
    const rx = Object.values(INGREDIENTS)
      .filter((i) => i.prescriptionIn?.includes("IN"))
      .map((i) => i.name.toLowerCase());
    for (const c of Object.values(CATEGORIES)) {
      for (const t of [...c.tips.clear, ...c.tips.found]) {
        expect(findProhibitedActives(t)).toEqual([]);
        for (const name of rx) expect(t.toLowerCase()).not.toContain(name);
        expect(t).not.toMatch(/\b(melasma|rosacea|eczema|psoriasis|acne vulgaris)\b/i);
      }
    }
  });

  it("has a tone word for every Fitzpatrick type", () => {
    expect(Object.keys(SKIN_TONE_LABELS)).toEqual(["I", "II", "III", "IV", "V", "VI"]);
  });
});

describe("samplePointsInShape", () => {
  it("is deterministic and keeps every point inside the zone", () => {
    const lm = canonicalLandmarks();
    const shape = zoneShape(lm, "left_cheek");
    const a = samplePointsInShape(shape, 20, seededRandom("x"), 0.005);
    const b = samplePointsInShape(shape, 20, seededRandom("x"), 0.005);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(10);
    for (const p of a) expect(pointInShape(p, shape)).toBe(true);
  });
});
