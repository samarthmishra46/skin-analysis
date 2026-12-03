import { canonicalLandmarksFor } from "@repo/core/testing";
import type { SkinAnalysis } from "@repo/core";
import { PARAMETER_IDS } from "@repo/core/taxonomy";
import { describe, expect, it } from "vitest";
import { PdfDoc, textWidth, toWinAnsi, wrapText } from "../src/pdf";
import { layoutReport, reportFilename } from "../src/report";
import { buildSlides } from "../src/results";

const decode = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");

/** Check every xref offset points at "<id> 0 obj". */
function checkXref(pdf: string) {
  const at = Number(/startxref\n(\d+)/.exec(pdf)![1]);
  expect(pdf.slice(at, at + 4)).toBe("xref");
  const rows = pdf.slice(at).split("\n").slice(3);
  rows.forEach((row, i) => {
    if (!/^\d{10} 00000 n $/.test(row)) return;
    const off = Number(row.slice(0, 10));
    expect(pdf.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
  });
}

describe("pdf writer", () => {
  it("writes a structurally valid PDF with images, text and pages", () => {
    const doc = new PdfDoc();
    const img = doc.addJpeg({
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      width: 2,
      height: 2,
    });
    doc.image(img, 40, 40, 100, 100);
    doc.text("Hello (world) \\ ₹499 – “quoted”", 40, 160, 12, { bold: true });
    doc.addPage();
    doc.rect(40, 40, 50, 20, { fill: [255, 0, 0] });
    const pdf = decode(doc.toBytes());
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf).toContain("/Count 2");
    expect(pdf).toContain("/Filter /DCTDecode");
    expect(pdf).toContain("(Hello \\(world\\) \\\\ Rs.499 \x96 \x93quoted\x94) Tj");
    checkXref(pdf);
  });

  it("maps text to WinAnsi, measures and wraps", () => {
    expect(toWinAnsi("a·b…ç✓")).toBe("a\xb7b\x85ç?");
    expect(textWidth("ii", 10)).toBeLessThan(textWidth("WW", 10));
    const lines = wrapText("one two three four five six seven", 10, 60);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(textWidth(l, 10)).toBeLessThanOrEqual(60);
  });
});

describe("report layout", () => {
  const analysis: SkinAnalysis = {
    imageQuality: { usable: true, issues: [] },
    profile: {
      skinType: "combination",
      sensitivity: false,
      fitzpatrickEstimate: "III",
      undertone: "warm",
      overallScore: 82,
      skinAgeEstimate: null,
    },
    parameters: PARAMETER_IDS.map((id) => ({ id, score: id === "pores" ? 45 : 88 })),
    concerns: [
      {
        concernId: "enlarged_pores",
        severity: "moderate",
        score: 50,
        confidence: 0.9,
        zones: ["nose_tip"],
        points: [],
        shape: "point",
        subtype: null,
        observation: "Visible pores on the nose.",
        redFlag: false,
        redFlagReason: null,
      },
    ],
    strengths: ["Even tone"],
    ingredientPlan: [],
    routineNotes: [],
    categoryNotes: [],
    disclaimer: "x",
  };

  it("lays out page 1, the category pages and the routine page", () => {
    const landmarks = canonicalLandmarksFor(900, 1200);
    const { slides, views } = buildSlides(analysis, {
      landmarks,
      width: 900,
      height: 1200,
      seed: "s",
    });
    const doc = new PdfDoc();
    const handles = slides.map(() =>
      doc.addJpeg({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 9, height: 12 }),
    );
    layoutReport(
      doc,
      {
        analysis,
        photo: { dataUrl: "data:,", width: 900, height: 1200 },
        landmarks,
        seed: "s",
        showSkinAge: false,
        demo: false,
        date: new Date("2026-12-03"),
        recommendations: {
          products: [
            {
              productId: "p1",
              variantId: null,
              cartId: null,
              sku: null,
              title: "Pore Clear Cleanser",
              imageUrl: null,
              url: null,
              priceMinor: 49900,
              currency: "INR",
              step: "cleanser",
              tier: "core",
              addressesConcerns: ["enlarged_pores"],
              reason: "Helps clear pores",
              timeOfDay: "both",
              howToUse: "Morning and night.",
            },
          ],
          missing: [],
          notes: [],
          catalogVersion: "1",
        },
      },
      slides,
      views,
      handles,
    );
    const pdf = decode(doc.toBytes());
    expect(pdf).toContain("/Count 6"); // page 1 + 13 categories (4 per page → 4 pages) + routine
    expect(pdf).toContain("(Skin Analysis Report) Tj");
    expect(pdf).toContain("(Skin tone: Wheatish) Tj");
    expect(pdf).toContain("(Grade C) Tj");
    expect(pdf).toContain("(Pore Clear Cleanser) Tj");
    expect(pdf).toContain("(Visible pores on the nose.) Tj");
    checkXref(pdf);
    expect(reportFilename(new Date("2026-12-03T10:00:00Z"))).toBe("skin-analysis-2026-12-03.pdf");

    // Tiers the brand hides are left out, like the on-screen routine.
    const hidden = new PdfDoc();
    layoutReport(
      hidden,
      {
        analysis,
        photo: { dataUrl: "data:,", width: 900, height: 1200 },
        landmarks,
        seed: "s",
        showSkinAge: false,
        demo: false,
        tiers: ["supporting"],
        recommendations: {
          products: [
            {
              productId: "p1",
              variantId: null,
              cartId: null,
              sku: null,
              title: "Pore Clear Cleanser",
              imageUrl: null,
              url: null,
              priceMinor: 49900,
              currency: "INR",
              step: "cleanser",
              tier: "core",
              addressesConcerns: ["enlarged_pores"],
              reason: "Helps clear pores",
              timeOfDay: "both",
              howToUse: "Morning and night.",
            },
          ],
          missing: [],
          notes: [],
          catalogVersion: "1",
        },
      },
      slides,
      views,
      slides.map(() =>
        hidden.addJpeg({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 9, height: 12 }),
      ),
    );
    expect(decode(hidden.toBytes())).toContain("/Count 5"); // no routine page
  });
});
