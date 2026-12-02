import { canonicalLandmarksFor } from "@repo/core/testing";
import type { SkinAnalysis } from "@repo/core";
import { beforeAll, describe, expect, it } from "vitest";
import { getAnonId } from "../src/api";
import { hexToRgba } from "../src/scan-animation";
import { buildMarkers, renderResults } from "../src/results";

beforeAll(async () => {
  await import("../src/index");
});

const analysis: SkinAnalysis = {
  imageQuality: { usable: true, issues: [] },
  profile: {
    skinType: "oily",
    sensitivity: false,
    fitzpatrickEstimate: "IV",
    undertone: "warm",
    overallScore: 74,
    skinAgeEstimate: 28,
  },
  parameters: [{ id: "pores", score: 55 }],
  concerns: [
    {
      concernId: "blackheads",
      severity: "moderate",
      score: 50,
      confidence: 0.9,
      zones: ["nose_tip"],
      points: [{ x: 0.1, y: 0.1 }],
      shape: "point",
      subtype: null,
      observation: "Signs of blackheads.",
      redFlag: false,
      redFlagReason: null,
    },
    {
      concernId: "dark_circles",
      severity: "mild",
      score: 20,
      confidence: 0.8,
      zones: ["left_under_eye", "right_under_eye"],
      points: [],
      shape: "area",
      subtype: null,
      observation: "Mild darkness.",
      redFlag: false,
      redFlagReason: null,
    },
    {
      concernId: "dullness",
      severity: "mild",
      score: 25,
      confidence: 0.8,
      zones: ["full_face"],
      points: [],
      shape: "area",
      subtype: null,
      observation: "Slightly dull.",
      redFlag: false,
      redFlagReason: null,
    },
    {
      concernId: "lesion_to_check",
      severity: "moderate",
      score: 50,
      confidence: 0.8,
      zones: ["left_cheek"],
      points: [],
      shape: "point",
      subtype: null,
      observation: "A spot worth checking.",
      redFlag: true,
      redFlagReason: "irregular_mole",
    },
  ],
  strengths: ["Even tone"],
  ingredientPlan: [
    {
      ingredient: "salicylic_acid",
      targetsConcerns: ["blackheads"],
      priority: 1,
      timeOfDay: "PM",
      cautions: null,
    },
  ],
  routineNotes: [],
  disclaimer: "This is a cosmetic analysis, not a medical diagnosis.",
};
const landmarks = canonicalLandmarksFor(900, 1200);

describe("results", () => {
  it("builds markers: model points outside the zone snap to the zone; global concerns are list-only", () => {
    const markers = buildMarkers(analysis, landmarks);
    expect(markers.map((m) => m.concern.concernId)).toEqual([
      "blackheads",
      "dark_circles",
      "lesion_to_check",
    ]);
    const pin = markers[0]!.pins[0]!;
    expect(pin.x).toBeGreaterThan(0.4); // (0.1, 0.1) was outside the nose → replaced
    expect(markers[1]!.zones).toEqual(["left_under_eye", "right_under_eye"]);
  });

  it("renders the red-flag card first, the score, and a treat button", () => {
    const el = renderResults(
      {
        analysis,
        photo: { dataUrl: "data:,", width: 900, height: 1200 },
        landmarks,
        demo: true,
        showSkinAge: true,
        onTreat: () => {},
        onRetake: () => {},
        onDelete: () => {},
      },
      { showCard: () => {} },
    );
    const text = el.textContent ?? "";
    expect(text).toContain("Please consult a dermatologist");
    expect(text.indexOf("Please consult a dermatologist")).toBeLessThan(text.indexOf("Skin score"));
    expect(text).toContain("Skin age: ~28");
    expect(text).toContain("Demo result");
    expect(el.querySelectorAll("g.marker")).toHaveLength(3);
    expect(
      [...el.querySelectorAll("button")].some((b) => b.textContent === "Treat these issues"),
    ).toBe(true);
  });
});

describe("<skin-scan>", () => {
  it("registers and renders a launcher by default, consent when opened", () => {
    const el = document.createElement("skin-scan") as HTMLElement & { open: () => void };
    el.setAttribute("key", "pk_test_abcdefghijklmnopqrstuvwx");
    document.body.append(el);
    const shadow = el.shadowRoot!;
    expect(shadow.querySelector(".launcher")?.textContent).toBe("Analyse my skin");
    el.open();
    expect(shadow.textContent).toContain("I am 18 or older");
    const continueBtn = [...shadow.querySelectorAll("button")].find(
      (b) => b.textContent === "Continue",
    ) as HTMLButtonElement;
    expect(continueBtn.disabled).toBe(true);
  });

  it("inline layout shows the intro card with custom heading", () => {
    const el = document.createElement("skin-scan");
    el.setAttribute("layout", "inline");
    el.setAttribute("heading", "Find your routine");
    document.body.append(el);
    expect(el.shadowRoot!.textContent).toContain("Find your routine");
  });
});

describe("utils", () => {
  it("persists a valid anon id", () => {
    const id = getAnonId(localStorage);
    expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(getAnonId(localStorage)).toBe(id);
  });
  it("hexToRgba", () => {
    expect(hexToRgba("#fff", 0.5)).toBe("rgba(255,255,255,0.5)");
    expect(hexToRgba("bogus", 1)).toBe("rgba(124,58,237,1)");
  });
});
