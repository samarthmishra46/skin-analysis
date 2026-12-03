import type { RecommendedProduct } from "@repo/core";
import { describe, expect, it } from "vitest";
import { renderRoutine } from "../src/routine";

function product(id: string, tier: RecommendedProduct["tier"]): RecommendedProduct {
  return {
    productId: id,
    variantId: null,
    cartId: id,
    sku: null,
    title: `Product ${id}`,
    imageUrl: null,
    url: null,
    priceMinor: 49900,
    currency: "INR",
    step: "serum",
    tier,
    addressesConcerns: ["dark_circles"],
    reason: "Because.",
    timeOfDay: "AM",
    howToUse: "Daily.",
  };
}

describe("routine", () => {
  it("numbers products in priority order (core first), marks #1 as best match", () => {
    const el = renderRoutine({
      result: {
        // The ranker may list a supporting product before a core one; core still comes first.
        products: [product("s1", "supporting"), product("c1", "core"), product("c2", "core")],
        missing: [],
        notes: [],
        catalogVersion: "1",
      },
      tiers: ["core", "supporting"],
      onAdd: async () => {},
    });
    const cards = [...el.querySelectorAll<HTMLElement>("article.product")];
    expect(cards.map((c) => c.querySelector(".title")!.textContent)).toEqual([
      "Product c1",
      "Product c2",
      "Product s1",
    ]);
    expect(cards.map((c) => c.querySelector(".rank")!.textContent)).toEqual([
      "#1 Best match",
      "#2",
      "#3",
    ]);
    expect(el.querySelector(".picked-for")!.textContent).toContain("for your dark circles.");
  });
});
