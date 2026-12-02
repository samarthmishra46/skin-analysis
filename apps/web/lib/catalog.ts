import { enrichProduct, type CatalogItem } from "@repo/ai";
import { Product, productsNeedingEnrichment, saveProductTags, tagsFromDoc } from "@repo/db";
import type { Types } from "mongoose";

/** Enrich products (bounded concurrency). Never throws; returns counts for logging. */
export async function enrichProducts(
  filter: { brandId?: Types.ObjectId | string; ids?: string[] },
  limit = 200,
  concurrency = 4,
) {
  const products = await productsNeedingEnrichment(filter, limit);
  let model = 0;
  let heuristic = 0;
  let failed = 0;
  let cost = 0;
  const queue = [...products];
  await Promise.all(
    Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        try {
          const r = await enrichProduct({
            title: p.title,
            description: p.description,
            productType: p.productType,
            tags: p.tags,
            ingredients:
              (p.raw as { ingredients?: string | null } | undefined)?.ingredients ?? null,
          });
          await saveProductTags(p._id, r.tags, {
            contentHash: p.contentHash,
            source: "AI",
            enrichedBy: r.model,
          });
          if (r.source === "model") model++;
          else heuristic++;
          cost += r.costUsd;
          if (r.warning) console.warn(`[enrich ${p._id}] ${r.warning}`);
        } catch (err) {
          failed++;
          console.error(`[enrich ${p._id}] failed: ${err instanceof Error ? err.message : err}`);
        }
      }
    }),
  );
  return {
    total: products.length,
    model,
    heuristic,
    failed,
    costUsd: Math.round(cost * 1e6) / 1e6,
  };
}

/** Load a brand's tagged, sellable catalog in the engine's shape. */
export async function loadCatalogItems(brandId: Types.ObjectId | string): Promise<CatalogItem[]> {
  const docs = await Product.find({
    brandId,
    inStock: true,
    published: true,
    aiTags: { $exists: true },
  }).lean();
  return docs.map((d) => ({
    id: String(d._id),
    externalId: d.externalId,
    title: d.title,
    url: d.url ?? null,
    imageUrl: d.imageUrl ?? null,
    priceMinor: d.priceMinor ?? null,
    currency: d.currency,
    inStock: d.inStock,
    published: d.published,
    variants: (d.variants ?? []).map((v) => ({
      externalId: v.externalId,
      title: v.title,
      sku: v.sku ?? null,
      priceMinor: v.priceMinor ?? null,
      inStock: v.inStock,
    })),
    tags: d.aiTags ? tagsFromDoc(d.aiTags) : null,
  }));
}
