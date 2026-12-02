import {
  CatalogProductInputSchema,
  RecommendationResultSchema,
  type SkinAnalysis,
} from "@repo/core";
import { DEMO_CATALOG } from "@repo/core/testing";
import { describe, expect, it } from "vitest";
import { heuristicEnrichment } from "../src/catalog/heuristics";
import { enrichProduct } from "../src/catalog/enrich";
import {
  deterministicPicks,
  isStrongExfoliant,
  prefilter,
  recommendProducts,
  validatePicks,
  type CatalogItem,
} from "../src/recommend/engine";
import { config, sampleAnalysis } from "./helpers";

const catalog: CatalogItem[] = DEMO_CATALOG.map((raw) => {
  const p = CatalogProductInputSchema.parse(raw);
  return {
    id: `id-${p.externalId}`,
    externalId: p.externalId,
    title: p.title,
    url: p.url ?? null,
    imageUrl: null,
    priceMinor: p.price !== undefined ? Math.round(p.price * 100) : null,
    currency: p.currency,
    inStock: p.inStock,
    published: p.published,
    variants: p.variants.map((v) => ({
      externalId: `gid://shopify/ProductVariant/${v.externalId.replace(/\D/g, "")}9`,
      title: v.title,
      sku: v.sku ?? null,
      priceMinor: v.price ? v.price * 100 : null,
      inStock: v.inStock,
    })),
    tags: heuristicEnrichment(p),
  };
});
const byExt = (ext: string) => catalog.find((c) => c.externalId === ext)!;

function analysisWith(
  concerns: [SkinAnalysis["concerns"][number]["concernId"], number][],
  extra: Partial<SkinAnalysis["profile"]> = {},
): SkinAnalysis {
  const a = sampleAnalysis();
  a.profile = { ...a.profile, ...extra };
  a.concerns = concerns.map(([concernId, score]) => ({
    concernId,
    severity: score >= 67 ? "severe" : score >= 34 ? "moderate" : "mild",
    score,
    confidence: 0.85,
    zones: ["left_cheek"],
    points: [],
    shape: "area",
    subtype: null,
    observation: "x",
    redFlag: false,
    redFlagReason: null,
  }));
  a.ingredientPlan = [];
  return a;
}

describe("heuristicEnrichment", () => {
  it("tags steps, actives with percentages, strength and time of day", () => {
    const peel = byExt("ex-01").tags!;
    expect(peel.step).toBe("exfoliant");
    expect(peel.actives.find((a) => a.ingredient === "aha")?.percent).toBe(10);
    expect(peel.strength).toBe("strong");
    expect(peel.timeOfDay).toBe("PM");
    expect(byExt("sn-01").tags!).toMatchObject({ step: "sunscreen", timeOfDay: "AM" });
    expect(byExt("se-02").tags!.timeOfDay).toBe("AM");
    expect(byExt("se-06").tags!.contraindications).toContain("pregnancy caution");
    expect(byExt("cl-01").tags!.strength).not.toBe("strong"); // wash-off
    expect(byExt("se-01").tags!.targetsConcerns).toEqual(
      expect.arrayContaining(["enlarged_pores", "excess_oil"]),
    );
    expect(byExt("ey-01").tags!.targetsConcerns).toEqual(
      expect.arrayContaining(["dark_circles", "under_eye_puffiness"]),
    );
  });

  it("covers every demo product with a known step", () => {
    expect(catalog.filter((c) => c.tags!.step === "other").map((c) => c.title)).toEqual([]);
  });

  it("enrichProduct falls back to heuristics in mock mode", async () => {
    const r = await enrichProduct(
      { title: "Niacinamide 10% Serum" },
      { config: config({ mock: true }) },
    );
    expect(r.source).toBe("heuristic");
    expect(r.tags.step).toBe("serum");
  });
});

describe("prefilter", () => {
  it("drops out-of-stock, strong products for sensitive skin, and keeps basics", () => {
    const a = analysisWith(
      [
        ["fine_lines", 60],
        ["loss_of_firmness", 50],
      ],
      { sensitivity: true },
    );
    const ids = prefilter(a, catalog, "IN").map((c) => c.item.externalId);
    expect(ids).not.toContain("se-09"); // out of stock
    expect(ids).not.toContain("se-06"); // strong retinal, sensitive shopper
    expect(ids).toEqual(expect.arrayContaining(["cl-02"]));
    expect(prefilter(a, catalog, "IN").some((c) => c.tags.step === "sunscreen")).toBe(true);
  });

  it("ranks products matching the strongest concerns first", () => {
    const top = prefilter(
      analysisWith([
        ["dark_spots", 80],
        ["hyperpigmentation", 70],
      ]),
      catalog,
      "IN",
    )
      .slice(0, 5)
      .map((c) => c.item.externalId);
    expect(top.some((id) => ["se-03", "se-04", "se-02"].includes(id))).toBe(true);
  });
});

describe("deterministic ranking", () => {
  const scenarios: [string, SkinAnalysis][] = [
    [
      "acne + oil",
      analysisWith(
        [
          ["inflammatory_acne", 70],
          ["blackheads", 55],
          ["excess_oil", 50],
          ["enlarged_pores", 40],
        ],
        { skinType: "oily" },
      ),
    ],
    [
      "pigmentation",
      analysisWith([
        ["dark_spots", 75],
        ["post_inflammatory_hyperpigmentation", 60],
        ["uneven_skin_tone", 40],
      ]),
    ],
    [
      "ageing, dry",
      analysisWith(
        [
          ["fine_lines", 60],
          ["loss_of_firmness", 55],
          ["dryness", 50],
          ["crows_feet", 40],
        ],
        { skinType: "dry" },
      ),
    ],
    [
      "sensitive redness",
      analysisWith(
        [
          ["redness", 60],
          ["irritation", 45],
          ["dehydration", 40],
        ],
        { sensitivity: true },
      ),
    ],
  ];

  it.each(scenarios)("%s → valid, tiered routine", (_name, analysis) => {
    const picks = deterministicPicks(analysis, prefilter(analysis, catalog, "IN"));
    expect(picks.length).toBeGreaterThanOrEqual(5);
    expect(picks.length).toBeLessThanOrEqual(8);
    expect(picks.filter((p) => p.tier === "core")).toHaveLength(3);
    expect(new Set(picks.map((p) => p.productId)).size).toBe(picks.length);
    const items = picks.map((p) => catalog.find((c) => c.id === p.productId)!);
    expect(items.filter((i) => isStrongExfoliant(i.tags!)).length).toBeLessThanOrEqual(1);
    const steps = items.map((i) => i.tags!.step).filter((s) => s !== "serum" && s !== "treatment");
    expect(new Set(steps).size).toBe(steps.length); // one per slot
    expect(items.filter((i) => i.tags!.step === "serum").length).toBeLessThanOrEqual(2);
  });

  it("includes a sunscreen when pigmentation or ageing concerns exist", () => {
    for (const [, a] of scenarios.slice(1, 3)) {
      const picks = deterministicPicks(a, prefilter(a, catalog, "IN"));
      expect(
        picks.some((p) => catalog.find((c) => c.id === p.productId)!.tags!.step === "sunscreen"),
      ).toBe(true);
    }
  });
});

describe("validatePicks (model output)", () => {
  const a = analysisWith([
    ["dark_spots", 75],
    ["fine_lines", 50],
  ]);
  const candidates = prefilter(a, catalog, "IN");

  it("drops hallucinated ids, fixes tiers to exactly 3 core, adds sunscreen, backfills to 5", () => {
    const warnings: string[] = [];
    const picks = validatePicks(
      [
        {
          productId: "id-se-03",
          tier: "core",
          addressesConcerns: ["dark_spots"],
          reason: "r",
          timeOfDay: "both",
          howToUse: "h",
        },
        {
          productId: "made-up-123",
          tier: "core",
          addressesConcerns: ["dark_spots"],
          reason: "r",
          timeOfDay: "both",
          howToUse: "h",
        },
        {
          productId: "id-se-03",
          tier: "core",
          addressesConcerns: ["dark_spots"],
          reason: "dup",
          timeOfDay: "both",
          howToUse: "h",
        },
      ],
      a,
      candidates,
      warnings,
    );
    expect(warnings.join(" ")).toMatch(/unknown product id made-up-123/);
    expect(picks.length).toBeGreaterThanOrEqual(5);
    expect(picks.filter((p) => p.tier === "core")).toHaveLength(3);
    expect(
      picks.some((p) => catalog.find((c) => c.id === p.productId)!.tags!.step === "sunscreen"),
    ).toBe(true);
  });

  it("rejects a second strong exfoliant and concerns the shopper doesn't have", () => {
    const picks = validatePicks(
      [
        {
          productId: "id-ex-01",
          tier: "core",
          addressesConcerns: ["dark_spots", "blackheads"],
          reason: "r",
          timeOfDay: "PM",
          howToUse: "h",
        },
        {
          productId: "id-se-06",
          tier: "core",
          addressesConcerns: ["fine_lines"],
          reason: "r",
          timeOfDay: "PM",
          howToUse: "h",
        },
      ],
      a,
      prefilter(a, catalog, "IN", 40),
    );
    const strong = picks.filter((p) =>
      isStrongExfoliant(catalog.find((c) => c.id === p.productId)!.tags!),
    );
    expect(strong.length).toBeLessThanOrEqual(1);
    expect(picks.flatMap((p) => p.addressesConcerns)).not.toContain("blackheads");
  });
});

describe("recommendProducts", () => {
  it("returns a schema-valid result with Shopify numeric cart ids and missing-ingredient suggestions", async () => {
    const a = analysisWith([
      ["dark_spots", 75],
      ["fine_lines", 50],
      ["milia", 40],
    ]);
    const out = await recommendProducts({
      analysis: a,
      catalog,
      platform: "SHOPIFY",
      market: "IN",
      catalogVersion: "v7",
      config: config({ mock: true }),
    });
    expect(RecommendationResultSchema.safeParse(out.result).success).toBe(true);
    expect(out.result.catalogVersion).toBe("v7");
    expect(out.result.products[0]!.cartId).toMatch(/^\d+$/);
    expect(out.model).toBe("mock");
  });

  it("falls back to deterministic ranking when the model errors", async () => {
    const failing = {
      beta: {
        messages: {
          parse: async () => {
            throw new Error("boom");
          },
        },
      },
    };
    const a = analysisWith([["blackheads", 60]]);
    const out = await recommendProducts({
      analysis: a,
      catalog,
      platform: "API",
      market: "IN",
      catalogVersion: "1",
      config: config(),
      client: failing as never,
    });
    expect(out.warnings[0]).toMatch(/deterministic/);
    expect(out.result.products.length).toBeGreaterThan(0);
    expect(out.result.products[0]!.cartId).toBeTruthy();
  });

  it("suggests ingredients when the catalog is empty", async () => {
    const out = await recommendProducts({
      analysis: analysisWith([["blackheads", 60]]),
      catalog: [],
      platform: "API",
      market: "IN",
      catalogVersion: "0",
      config: config({ mock: true }),
    });
    expect(out.result.products).toEqual([]);
    expect(out.result.missing[0]!.ingredients).toContain("salicylic_acid");
    expect(out.result.missing[0]!.ingredients).not.toContain("adapalene");
  });
});
