import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ALL_MODELS,
  Brand,
  connectDb,
  Consent,
  ConversionEvent,
  disconnectDb,
  hitRateLimit,
  pingDb,
  Product,
  RateLimit,
  Scan,
} from "../src/index";

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDb(mongod.getUri("skin_analysis_test"));
  await Promise.all(ALL_MODELS.map((m) => m.syncIndexes()));
});

afterAll(async () => {
  await disconnectDb();
  await mongod?.stop();
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
});

async function makeBrand(slug = "dermaco-dev") {
  return Brand.create({ name: "Dev Brand", slug, platform: "API" });
}

describe("connection", () => {
  it("pings", async () => {
    expect(await pingDb()).toBe(true);
  });
});

describe("Brand", () => {
  it("applies defaults", async () => {
    const b = await makeBrand();
    expect(b.plan).toBe("free");
    expect(b.market).toBe("IN");
    expect(b.widgetConfig).toEqual({});
  });

  it("enforces unique slugs", async () => {
    await makeBrand("same");
    await expect(makeBrand("same")).rejects.toThrow(/duplicate key/);
  });

  it("allows many API brands without a shopDomain but unique shop domains", async () => {
    await makeBrand("a");
    await makeBrand("b");
    await Brand.create({
      name: "S1",
      slug: "s1",
      platform: "SHOPIFY",
      shopDomain: "x.myshopify.com",
    });
    await expect(
      Brand.create({ name: "S2", slug: "s2", platform: "SHOPIFY", shopDomain: "x.myshopify.com" }),
    ).rejects.toThrow(/duplicate key/);
  });
});

describe("Product", () => {
  it("is unique per brand + externalId and embeds variants and tags", async () => {
    const b = await makeBrand();
    const p = await Product.create({
      brandId: b._id,
      externalId: "sku-1",
      title: "Niacinamide Serum",
      contentHash: "h1",
      priceMinor: 59900,
      variants: [{ externalId: "v1", title: "30ml", priceMinor: 59900 }],
      aiTags: { step: "serum", targetsConcerns: ["enlarged_pores"], strength: "gentle" },
    });
    expect(p.variants[0]?.inStock).toBe(true);
    expect(p.aiTags?.source).toBe("AI");
    await expect(
      Product.create({ brandId: b._id, externalId: "sku-1", title: "Dup", contentHash: "h2" }),
    ).rejects.toThrow(/duplicate key/);
  });

  it("does not load embeddings unless asked", async () => {
    const b = await makeBrand();
    await Product.create({
      brandId: b._id,
      externalId: "e",
      title: "E",
      contentHash: "h",
      embedding: [0.1, 0.2],
    });
    expect((await Product.findOne({ externalId: "e" }).lean())?.embedding).toBeUndefined();
    expect(
      (await Product.findOne({ externalId: "e" }).select("+embedding").lean())?.embedding,
    ).toEqual([0.1, 0.2]);
  });
});

describe("Scan", () => {
  it("defaults to PROCESSING/queued and rejects unknown statuses", async () => {
    const b = await makeBrand();
    const c = await Consent.create({
      brandId: b._id,
      anonId: "anon-12345",
      ageConfirmed: true,
      noticeVersion: "v1",
    });
    const s = await Scan.create({
      brandId: b._id,
      consentId: c._id,
      anonId: "anon-12345",
      imageHash: "abc",
    });
    expect(s.status).toBe("PROCESSING");
    expect(s.progress).toBe("queued");
    s.set("status", "NOPE");
    await expect(s.save()).rejects.toThrow(/status/);
  });
});

describe("ConversionEvent", () => {
  it("dedupes orders by externalId but allows many add-to-cart events without one", async () => {
    const b = await makeBrand();
    const c = await Consent.create({
      brandId: b._id,
      anonId: "anon-12345",
      ageConfirmed: true,
      noticeVersion: "v1",
    });
    const s = await Scan.create({
      brandId: b._id,
      consentId: c._id,
      anonId: "anon-12345",
      imageHash: "abc",
    });
    await ConversionEvent.create({ scanId: s._id, brandId: b._id, type: "ADD_TO_CART" });
    await ConversionEvent.create({ scanId: s._id, brandId: b._id, type: "ADD_TO_CART" });
    await ConversionEvent.create({
      scanId: s._id,
      brandId: b._id,
      type: "ORDER",
      externalId: "o-1",
    });
    await expect(
      ConversionEvent.create({ scanId: s._id, brandId: b._id, type: "ORDER", externalId: "o-1" }),
    ).rejects.toThrow(/duplicate key/);
  });
});

describe("hitRateLimit", () => {
  it("allows up to the limit within a window, then blocks", async () => {
    const now = Date.UTC(2026, 11, 1, 10, 15);
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await hitRateLimit("ip:abc", 5, 3600, now));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, true, true, false]);
    expect(results[0]?.remaining).toBe(4);
    expect(results[5]?.remaining).toBe(0);
    expect(results[0]?.resetAt.toISOString()).toBe("2026-12-01T11:00:00.000Z");
  });

  it("starts fresh in the next window and keeps keys separate", async () => {
    const now = Date.UTC(2026, 11, 1, 10, 59);
    for (let i = 0; i < 5; i++) await hitRateLimit("ip:abc", 5, 3600, now);
    expect((await hitRateLimit("ip:abc", 5, 3600, now)).allowed).toBe(false);
    expect((await hitRateLimit("ip:other", 5, 3600, now)).allowed).toBe(true);
    expect((await hitRateLimit("ip:abc", 5, 3600, now + 60_000)).allowed).toBe(true);
  });

  it("has a TTL index so expired windows are cleaned up", async () => {
    const ttl = (await RateLimit.listIndexes()).find((i) => i.key.expiresAt === 1);
    expect(ttl?.expireAfterSeconds).toBe(0);
  });
});
