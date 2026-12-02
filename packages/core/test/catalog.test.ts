import { describe, expect, it } from "vitest";
import { concernsForIngredient } from "../src/concerns";
import { catalogFromCsv, CatalogProductInputSchema, parseCsv } from "../src/schemas/catalog";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, commas and newlines in fields, CRLF and BOM", () => {
    const rows = parseCsv('﻿a,b,c\r\n1,"two, 2","say ""hi""\nthere"\r\n\r\n4,5,6\n');
    expect(rows).toEqual([
      ["a", "b", "c"],
      ["1", "two, 2", 'say "hi"\nthere'],
      ["4", "5", "6"],
    ]);
  });
});

describe("catalogFromCsv", () => {
  it("imports one row per product with aliases and coercion", () => {
    const csv = [
      "id,name,description,type,price,currency,in_stock,tags,ingredients,image_url",
      'p1,Niacinamide 10% Serum,"Pore-refining serum",Serum,599,inr,yes,"pores, oil",Niacinamide;Zinc PCA,https://cdn.example.com/p1.jpg',
      "p2,Gentle Cleanser,,Cleanser,349.50,INR,no,,,",
    ].join("\n");
    const { products, errors } = catalogFromCsv(csv);
    expect(errors).toEqual([]);
    expect(products).toHaveLength(2);
    expect(products[0]).toMatchObject({
      externalId: "p1",
      title: "Niacinamide 10% Serum",
      price: 599,
      currency: "INR",
      inStock: true,
      tags: ["pores", "oil"],
    });
    expect(products[1]).toMatchObject({ price: 349.5, inStock: false });
  });

  it("merges Shopify-style variant rows by handle", () => {
    const csv = [
      "Handle,Title,Body (HTML),Variant SKU,Variant Price,Status",
      "spf-50,Daily Sunscreen SPF 50,Light gel,SPF-30ML,399,active",
      "spf-50,,,SPF-50ML,599,active",
    ].join("\n");
    const { products, errors } = catalogFromCsv(csv);
    expect(errors).toEqual([]);
    expect(products).toHaveLength(1);
    expect(products[0]!.variants.map((v) => v.sku)).toEqual(["SPF-30ML", "SPF-50ML"]);
    expect(products[0]!.published).toBe(true);
  });

  it("reports missing columns and invalid rows", () => {
    expect(catalogFromCsv("foo,bar\n1,2").errors[0]!.message).toMatch(/title/);
    const { errors } = catalogFromCsv("id,title,image_url\np1,Serum,not-a-url");
    expect(errors[0]!.message).toMatch(/imageUrl/);
  });
});

describe("CatalogProductInputSchema", () => {
  it("applies defaults", () => {
    expect(CatalogProductInputSchema.parse({ externalId: "x", title: "T" })).toMatchObject({
      description: "",
      currency: "INR",
      inStock: true,
      variants: [],
    });
  });
});

describe("concernsForIngredient", () => {
  it("inverts helpfulIngredients", () => {
    expect(concernsForIngredient("salicylic_acid")).toEqual(
      expect.arrayContaining(["blackheads", "whiteheads"]),
    );
    expect(concernsForIngredient("broad_spectrum_spf")).toContain("dark_spots");
  });
});
