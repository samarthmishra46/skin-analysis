import { CatalogProductInputSchema, type ProductEnrichment } from "@repo/core";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ALL_MODELS,
  Brand,
  connectDb,
  deleteCatalogProduct,
  disconnectDb,
  Product,
  productsNeedingEnrichment,
  saveProductTags,
  upsertCatalog,
} from "../src/index";

let mongod: MongoMemoryServer;
beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDb(mongod.getUri("skin_catalog_test"));
  await Promise.all(ALL_MODELS.map((m) => m.syncIndexes()));
});
afterAll(async () => {
  await disconnectDb();
  await mongod?.stop();
});
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
});

const input = (over: Record<string, unknown> = {}) =>
  CatalogProductInputSchema.parse({
    externalId: "p1",
    title: "Niacinamide 10% Serum",
    description: "Pores",
    price: 599,
    variants: [{ externalId: "v1", price: 599 }],
    ...over,
  });
const tags: ProductEnrichment = {
  step: "serum",
  actives: [{ ingredient: "niacinamide", name: "Niacinamide", percent: 10 }],
  targetsConcerns: ["enlarged_pores"],
  suitableSkinTypes: ["oily"],
  timeOfDay: "both",
  strength: "medium",
  contraindications: [],
};

describe("upsertCatalog", () => {
  it("creates, is idempotent, and only re-enriches on content changes", async () => {
    const brand = await Brand.create({ name: "B", slug: "b", platform: "API" });
    const first = await upsertCatalog(brand._id, [input()]);
    expect(first).toMatchObject({ created: 1, updated: 0, catalogVersion: 1 });
    expect(first.toEnrich).toHaveLength(1);
    const p = (await Product.findOne({ externalId: "p1" }).lean())!;
    expect(p.priceMinor).toBe(59900);

    await saveProductTags(p._id, tags, {
      contentHash: p.contentHash,
      source: "AI",
      enrichedBy: "test",
    });
    const again = await upsertCatalog(brand._id, [input()]);
    expect(again).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    expect(again.toEnrich).toEqual([]);

    const priceOnly = await upsertCatalog(brand._id, [
      input({ price: 649, variants: [{ externalId: "v1", price: 649 }] }),
    ]);
    expect(priceOnly.updated).toBe(1);
    expect(priceOnly.toEnrich).toEqual([]); // price isn't enrichment content

    const copy = await upsertCatalog(brand._id, [input({ description: "Now with zinc" })]);
    expect(copy.toEnrich).toHaveLength(1);
    expect(await productsNeedingEnrichment({ brandId: brand._id })).toHaveLength(1);
  });

  it("keeps brand-edited tags when content changes", async () => {
    const brand = await Brand.create({ name: "B", slug: "b2", platform: "API" });
    await upsertCatalog(brand._id, [input()]);
    const p = (await Product.findOne({ externalId: "p1" }).lean())!;
    await saveProductTags(p._id, tags, {
      contentHash: p.contentHash,
      source: "EDITED",
      enrichedBy: "brand",
    });
    const r = await upsertCatalog(brand._id, [input({ description: "changed" })]);
    expect(r.toEnrich).toEqual([]);
    expect((await Product.findById(p._id).lean())!.aiTags?.source).toBe("EDITED");
  });

  it("derives stock from variants and bumps the version on delete", async () => {
    const brand = await Brand.create({ name: "B", slug: "b3", platform: "API" });
    await upsertCatalog(brand._id, [input({ variants: [{ externalId: "v1", inStock: false }] })]);
    expect((await Product.findOne({ externalId: "p1" }).lean())!.inStock).toBe(false);
    const before = (await Brand.findById(brand._id).lean())!.catalogVersion;
    expect(await deleteCatalogProduct(brand._id, "p1")).toBe(true);
    expect((await Brand.findById(brand._id).lean())!.catalogVersion).toBe(before + 1);
    expect(await deleteCatalogProduct(brand._id, "p1")).toBe(false);
  });
});
