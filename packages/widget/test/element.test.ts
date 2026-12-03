import { canonicalLandmarksFor } from "@repo/core/testing";
import type { SkinAnalysis } from "@repo/core";
import { beforeAll, describe, expect, it } from "vitest";
import { getAnonId } from "../src/api";
import { hexToRgba } from "../src/scan-animation";
import { buildSlides, renderResults, skinToneLabel } from "../src/results";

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
  categoryNotes: [{ id: "pores", tips: ["Use a salicylic acid cleanser 3 times a week."] }],
  disclaimer: "This is a cosmetic analysis, not a medical diagnosis.",
};
const landmarks = canonicalLandmarksFor(900, 1200);

const baseOpts = {
  analysis,
  photo: { dataUrl: "data:,", width: 900, height: 1200 },
  landmarks,
  demo: true,
  showSkinAge: true,
  seed: "scan-1",
  onTreat: () => {},
  onRetake: () => {},
  onDelete: () => {},
};

describe("results", () => {
  it("builds an Overview slide plus one slide per category", () => {
    const { slides } = buildSlides(analysis, { landmarks, width: 900, height: 1200, seed: "s" });
    expect(slides.map((sl) => sl.key)).toEqual([
      "overview",
      "acne",
      "wrinkles",
      "pigmentation",
      "pores",
      "dark_circles",
      "oiliness",
      "redness",
      "texture",
      "radiance", // dullness was found → extra tab
    ]);
    // Overview combines the pores, dark circles and red-flag layers (full_face is list-only).
    expect(slides[0]!.layers.map((l) => l.category)).toEqual(["pores", "dark_circles", null]);
    expect(slides.find((sl) => sl.key === "acne")!.layers[0]!.shapes).toHaveLength(0);
  });

  it("renders header, carousel, graded tabs and the overview panel", () => {
    const el = renderResults({ ...baseOpts, onDownloadPdf: async () => {} });
    const text = el.textContent ?? "";
    expect(text).toContain("Free Skin Analysis");
    expect(text).toContain("Download PDF");
    expect(text).toContain("Please consult a dermatologist");
    expect(text.indexOf("Please consult a dermatologist")).toBeLessThan(
      text.indexOf("All conditions together"),
    );
    expect(text).toContain("74/ 100 · oily · Tan · skin age ~28");
    expect(text).toContain("Demo result");
    expect(el.querySelectorAll(".slide")).toHaveLength(10);
    const tabs = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((t) => t.textContent)).toContain("Pores C");
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    expect(el.querySelector<HTMLButtonElement>(".nav.prev")!.disabled).toBe(true);
    expect(
      [...el.querySelectorAll("button")].some((b) => b.textContent === "Treat these issues"),
    ).toBe(true);
  });

  it("selecting a tab shows that category's grade, findings and tips", () => {
    const el = renderResults(baseOpts);
    const pores = [...el.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (t) => t.dataset.key === "pores",
    )!;
    pores.click();
    expect(pores.getAttribute("aria-selected")).toBe("true");
    expect(el.querySelector(".detail-title")!.textContent).toBe("Pores");
    expect(el.querySelector(".detail-sub")!.textContent).toBe("Grade CModerate");
    expect(el.querySelector(".panel")!.textContent).toContain("Signs of blackheads.");
    expect(el.querySelector(".panel")!.textContent).toContain("salicylic acid cleanser 3 times");
    expect(el.querySelector<HTMLButtonElement>(".nav.prev")!.disabled).toBe(false);
    expect(el.querySelector(".scorebar")!.classList.contains("hidden")).toBe(true);
    el.querySelector<HTMLButtonElement>(".nav.next")!.click();
    expect(el.querySelector(".detail-title")!.textContent).toBe("Dark Circles");
  });

  it("hides the PDF button when disabled and maps tone words with an override", () => {
    const el = renderResults({ ...baseOpts, pdf: false, onDownloadPdf: async () => {} });
    expect(el.querySelector(".pdf-btn")).toBeNull();
    expect(skinToneLabel("III")).toBe("Wheatish");
    expect(skinToneLabel("III", "a,b,c,d,e,f")).toBe("c");
    expect(skinToneLabel("III", "too,few")).toBe("Wheatish");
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
