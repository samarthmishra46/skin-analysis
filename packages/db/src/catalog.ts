/**
 * Catalog persistence: idempotent upserts with content hashing (re-enrich only when the
 * enrichment-relevant fields change) and a per-brand catalogVersion for recommendation caching.
 */

import { createHash } from "node:crypto";
import type { CatalogProductInput, ProductEnrichment } from "@repo/core";
import type { Types } from "mongoose";
import { Brand, Product } from "./models";

const toMinor = (major: number | undefined) =>
  major === undefined ? undefined : Math.round(major * 100);

/** Hash of the fields the enrichment model reads. */
export function productContentHash(
  p: Pick<CatalogProductInput, "title" | "description" | "productType" | "tags" | "ingredients">,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        p.title,
        p.description,
        p.productType ?? "",
        [...p.tags].sort(),
        p.ingredients ?? "",
      ]),
    )
    .digest("hex")
    .slice(0, 32);
}

export interface UpsertResult {
  created: number;
  updated: number;
  unchanged: number;
  /** Products whose tags must be (re)generated. */
  toEnrich: string[];
  catalogVersion: number;
}

export async function upsertCatalog(
  brandId: Types.ObjectId | string,
  products: CatalogProductInput[],
): Promise<UpsertResult> {
  const existing = await Product.find({
    brandId,
    externalId: { $in: products.map((p) => p.externalId) },
  })
    .select(
      "externalId contentHash aiTags.source aiTags.enrichedFromHash priceMinor inStock published title imageUrl url variants",
    )
    .lean();
  const byExt = new Map(existing.map((e) => [e.externalId, e]));
  const result: UpsertResult = {
    created: 0,
    updated: 0,
    unchanged: 0,
    toEnrich: [],
    catalogVersion: 0,
  };

  const ops = products.map((p) => {
    const contentHash = productContentHash(p);
    const variants = p.variants.map((v) => ({
      externalId: v.externalId,
      title: v.title,
      sku: v.sku,
      priceMinor: toMinor(v.price),
      inStock: v.inStock,
    }));
    const variantPrices = variants
      .map((v) => v.priceMinor)
      .filter((x): x is number => x !== undefined);
    const doc = {
      title: p.title,
      description: p.description,
      productType: p.productType,
      handle: p.handle,
      url: p.url,
      imageUrl: p.imageUrl,
      priceMinor:
        toMinor(p.price) ?? (variantPrices.length ? Math.min(...variantPrices) : undefined),
      currency: p.currency,
      inStock: p.variants.length ? p.variants.some((v) => v.inStock) && p.inStock : p.inStock,
      published: p.published,
      tags: p.tags,
      raw: { ingredients: p.ingredients ?? null },
      contentHash,
      variants,
    };
    const prev = byExt.get(p.externalId);
    if (!prev) result.created++;
    else {
      const same =
        prev.contentHash === contentHash &&
        prev.priceMinor === doc.priceMinor &&
        prev.inStock === doc.inStock &&
        prev.published === doc.published &&
        prev.title === doc.title &&
        (prev.imageUrl ?? undefined) === doc.imageUrl &&
        (prev.url ?? undefined) === doc.url &&
        JSON.stringify(prev.variants ?? []) ===
          JSON.stringify(
            variants.map((v) =>
              Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)),
            ),
          );
      if (same) result.unchanged++;
      else result.updated++;
    }
    return {
      updateOne: {
        filter: { brandId, externalId: p.externalId },
        update: { $set: doc },
        upsert: true,
      },
    };
  });
  if (ops.length) await Product.bulkWrite(ops, { ordered: false });

  // Which products need tags: new, or content changed and tags were AI-generated (edited tags are kept).
  const after = await Product.find({
    brandId,
    externalId: { $in: products.map((p) => p.externalId) },
  })
    .select("_id contentHash aiTags.source aiTags.enrichedFromHash")
    .lean();
  for (const p of after) {
    const tags = p.aiTags;
    if (!tags || (tags.source !== "EDITED" && tags.enrichedFromHash !== p.contentHash))
      result.toEnrich.push(String(p._id));
  }

  result.catalogVersion = await bumpCatalogVersion(brandId, result.created + result.updated > 0);
  return result;
}

export async function bumpCatalogVersion(
  brandId: Types.ObjectId | string,
  changed = true,
): Promise<number> {
  const brand = changed
    ? await Brand.findByIdAndUpdate(
        brandId,
        { $inc: { catalogVersion: 1 } },
        { returnDocument: "after" },
      ).lean()
    : await Brand.findById(brandId).select("catalogVersion").lean();
  return brand?.catalogVersion ?? 0;
}

export async function deleteCatalogProduct(
  brandId: Types.ObjectId | string,
  externalId: string,
): Promise<boolean> {
  const res = await Product.deleteOne({ brandId, externalId });
  if (res.deletedCount) await bumpCatalogVersion(brandId);
  return res.deletedCount > 0;
}

/** Products that need AI tags (new or content changed since last AI enrichment). */
export async function productsNeedingEnrichment(
  filter: { brandId?: Types.ObjectId | string; ids?: string[] },
  limit = 50,
) {
  const products = await Product.find({
    ...(filter.brandId ? { brandId: filter.brandId } : {}),
    ...(filter.ids ? { _id: { $in: filter.ids } } : {}),
    $or: [
      { aiTags: { $exists: false } },
      {
        $and: [
          { "aiTags.source": { $ne: "EDITED" } },
          { $expr: { $ne: ["$aiTags.enrichedFromHash", "$contentHash"] } },
        ],
      },
    ],
  })
    .limit(limit)
    .lean();
  return products;
}

export async function saveProductTags(
  productId: Types.ObjectId | string,
  tags: ProductEnrichment,
  meta: { contentHash: string; source: "AI" | "EDITED"; enrichedBy: string },
): Promise<void> {
  const product = await Product.findByIdAndUpdate(
    productId,
    {
      $set: {
        aiTags: {
          step: tags.step,
          actives: tags.actives.map((a) => ({
            ingredient: a.ingredient ?? undefined,
            name: a.name,
            percent: a.percent ?? undefined,
          })),
          targetsConcerns: tags.targetsConcerns,
          skinTypes: tags.suitableSkinTypes,
          timeOfDay: tags.timeOfDay,
          strength: tags.strength,
          contraindications: tags.contraindications,
          source: meta.source,
          enrichedFromHash: meta.contentHash,
          enrichedBy: meta.enrichedBy,
          enrichedAt: new Date(),
        },
      },
    },
    { projection: { brandId: 1 } },
  ).lean();
  if (product) await bumpCatalogVersion(product.brandId);
}

/** Stored tags → the enrichment shape the engine uses. */
export function tagsFromDoc(
  t: NonNullable<Awaited<ReturnType<typeof productsNeedingEnrichment>>[number]["aiTags"]>,
): ProductEnrichment {
  return {
    step: t.step as ProductEnrichment["step"],
    actives: (t.actives ?? []).map((a) => ({
      ingredient: (a.ingredient ?? null) as ProductEnrichment["actives"][number]["ingredient"],
      name: a.name ?? a.ingredient ?? "",
      percent: a.percent ?? null,
    })),
    targetsConcerns: (t.targetsConcerns ?? []) as ProductEnrichment["targetsConcerns"],
    suitableSkinTypes: (t.skinTypes ?? []) as ProductEnrichment["suitableSkinTypes"],
    timeOfDay: (t.timeOfDay ?? "both") as ProductEnrichment["timeOfDay"],
    strength: (t.strength ?? "gentle") as ProductEnrichment["strength"],
    contraindications: t.contraindications ?? [],
  };
}
