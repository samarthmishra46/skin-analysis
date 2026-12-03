import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CONCERN_IDS, CONCERNS, concernDisplayName } from "../src/concerns";
import {
  findProhibitedActives,
  INGREDIENT_IDS,
  INGREDIENTS,
  PROHIBITED_ACTIVES,
} from "../src/ingredients";
import { PARAMETER_IDS, SKIN_PARAMETERS } from "../src/parameters";
import {
  ConcernFindingSchema,
  SkinAnalysisSchema,
  severityFromScore,
  type SkinAnalysis,
} from "../src/schemas/analysis";
import { ZONE_IDS } from "../src/zones";

describe("concern taxonomy", () => {
  it("ids are unique and every id has a definition", () => {
    expect(new Set(CONCERN_IDS).size).toBe(CONCERN_IDS.length);
    expect(Object.keys(CONCERNS).sort()).toEqual([...CONCERN_IDS].sort());
    for (const id of CONCERN_IDS) expect(CONCERNS[id].id).toBe(id);
  });

  it.each(CONCERN_IDS)("%s references valid zones, ingredients and parameter", (id) => {
    const c = CONCERNS[id];
    expect(c.typicalZones.length).toBeGreaterThan(0);
    for (const zId of c.typicalZones) expect(ZONE_IDS).toContain(zId);
    for (const ing of c.helpfulIngredients) expect(INGREDIENT_IDS).toContain(ing);
    if (c.parameter) expect(PARAMETER_IDS).toContain(c.parameter);
    expect(c.description.length).toBeLessThan(120);
  });

  it("red-flag concerns recommend no ingredients", () => {
    const flagged = CONCERN_IDS.filter((id) => CONCERNS[id].alwaysRedFlag);
    expect(flagged).toEqual(expect.arrayContaining(["nodulocystic_acne", "lesion_to_check"]));
    for (const id of flagged) expect(CONCERNS[id].helpfulIngredients).toHaveLength(0);
  });

  it("non-red-flag concerns recommend at least one ingredient", () => {
    for (const id of CONCERN_IDS) {
      if (!CONCERNS[id].alwaysRedFlag)
        expect(CONCERNS[id].helpfulIngredients.length).toBeGreaterThan(0);
    }
  });

  it("uses 'possible' wording for condition-like concerns", () => {
    expect(concernDisplayName("melasma_like_patches")).toMatch(/^Possible /);
    expect(concernDisplayName("rosacea_like_redness")).toMatch(/^Possible /);
    expect(concernDisplayName("blackheads")).toBe("Blackheads");
  });

  it("no consumer copy names a definite disease", () => {
    for (const c of Object.values(CONCERNS)) {
      expect(`${c.name} ${c.description}`).not.toMatch(
        /\b(melasma|rosacea|eczema|psoriasis|melanoma|carcinoma)\b/i,
      );
    }
  });
});

describe("ingredients", () => {
  it("every id has a definition and none is prohibited", () => {
    expect(Object.keys(INGREDIENTS).sort()).toEqual([...INGREDIENT_IDS].sort());
    for (const ing of Object.values(INGREDIENTS)) {
      expect(findProhibitedActives(`${ing.id} ${ing.name}`)).toEqual([]);
    }
  });

  it("detects prohibited actives in free text", () => {
    expect(findProhibitedActives("Try a Tretinoin cream")).toEqual(["tretinoin"]);
    expect(findProhibitedActives("Use niacinamide and SPF")).toEqual([]);
    expect(PROHIBITED_ACTIVES).toContain("hydroquinone");
  });

  it("marks adapalene as prescription-only in India", () => {
    expect(INGREDIENTS.adapalene.prescriptionIn).toContain("IN");
  });
});

describe("parameters", () => {
  it("every id has a definition", () => {
    expect(Object.keys(SKIN_PARAMETERS).sort()).toEqual([...PARAMETER_IDS].sort());
  });
});

const sample: SkinAnalysis = {
  imageQuality: { usable: true, issues: [] },
  profile: {
    skinType: "combination",
    sensitivity: false,
    fitzpatrickEstimate: "IV",
    undertone: "warm",
    overallScore: 72,
    skinAgeEstimate: null,
  },
  parameters: [
    { id: "pigmentation", score: 61 },
    { id: "pores", score: 55 },
  ],
  concerns: [
    {
      concernId: "blackheads",
      severity: "moderate",
      score: 48,
      confidence: 0.82,
      zones: ["nose_tip"],
      points: [{ x: 0.51, y: 0.58 }],
      shape: "point",
      subtype: null,
      observation: "Signs of clustered blackheads on the nose.",
      redFlag: false,
      redFlagReason: null,
    },
    {
      concernId: "dark_circles",
      severity: "mild",
      score: 30,
      confidence: 0.7,
      zones: ["left_under_eye", "right_under_eye"],
      points: [],
      shape: "area",
      subtype: "pigmented",
      observation: "Mild brownish darkness under both eyes.",
      redFlag: false,
      redFlagReason: null,
    },
  ],
  strengths: ["Even hydration across the cheeks"],
  ingredientPlan: [
    {
      ingredient: "salicylic_acid",
      targetsConcerns: ["blackheads"],
      priority: 1,
      timeOfDay: "PM",
      cautions: "Start 3 nights a week.",
    },
  ],
  routineNotes: ["Use sunscreen every morning."],
  categoryNotes: [{ id: "pores", tips: ["Use a salicylic acid cleanser 3 times a week."] }],
  disclaimer: "This is a cosmetic analysis, not a medical diagnosis.",
};

describe("SkinAnalysisSchema", () => {
  it("accepts a well-formed analysis", () => {
    expect(SkinAnalysisSchema.parse(sample)).toEqual(sample);
  });

  it("rejects unknown zones, concerns and ingredients", () => {
    const badZone = structuredClone(sample) as unknown as { concerns: { zones: string[] }[] };
    badZone.concerns[0]!.zones = ["left_ear"];
    expect(SkinAnalysisSchema.safeParse(badZone).success).toBe(false);

    const badIngredient = structuredClone(sample) as unknown as {
      ingredientPlan: { ingredient: string }[];
    };
    badIngredient.ingredientPlan[0]!.ingredient = "tretinoin";
    expect(SkinAnalysisSchema.safeParse(badIngredient).success).toBe(false);
  });

  it("rejects out-of-range scores and points", () => {
    const f = { ...sample.concerns[0]!, score: 140 };
    expect(ConcernFindingSchema.safeParse(f).success).toBe(false);
    const g = { ...sample.concerns[0]!, points: [{ x: 1.4, y: 0.2 }] };
    expect(ConcernFindingSchema.safeParse(g).success).toBe(false);
  });

  it("converts to JSON Schema without tuples", () => {
    const json = JSON.stringify(z.toJSONSchema(SkinAnalysisSchema));
    expect(json).not.toContain("prefixItems");
    expect(json).toContain("left_under_eye");
  });

  it("maps scores to severity bands", () => {
    expect(severityFromScore(10)).toBe("mild");
    expect(severityFromScore(50)).toBe("moderate");
    expect(severityFromScore(90)).toBe("severe");
  });
});
